const crypto = require('crypto');
const players = require('../data/players');
const { getTeamConfig } = require('../data/teams');
const storage = require('./roomStorage');

const AUCTION_TIMER_SECONDS = 30;
const MAX_RETAINED_PLAYERS = 6;
const DEFAULT_PURSE_CRORE = 100;
const BID_INCREMENT_CRORE = 0.2;
const MAX_CAS_RETRIES = 3;

function roundCrore(value) {
  return Math.round(Number(value) * 100) / 100;
}

function getSelectedPlayers(playerIds, teamKey) {
  const selectedIds = [...new Set(Array.isArray(playerIds) ? playerIds : [])];
  if (selectedIds.length > MAX_RETAINED_PLAYERS) {
    throw new Error(`You can retain up to ${MAX_RETAINED_PLAYERS} players.`);
  }
  const selectedPlayers = selectedIds.map((playerId) =>
    players.find((player) => player.id === playerId),
  );
  if (selectedPlayers.some((player) => !player)) {
    throw new Error('One or more retained players are invalid.');
  }
  if (teamKey && selectedPlayers.some((player) => player.team !== teamKey)) {
    throw new Error('One or more retained players do not belong to the selected team.');
  }
  return selectedPlayers;
}

function getRetainedCost(retainedPlayers) {
  return roundCrore(retainedPlayers.reduce((total, player) => total + player.basePrice, 0));
}

function getCurrentPlayer(room) {
  return room.players[room.currentPlayerIndex] || null;
}

function resetTimer(room, now = Date.now()) {
  room.timerEndsAt = now + AUCTION_TIMER_SECONDS * 1000;
}

function moveToNextPlayer(room, now = Date.now()) {
  room.currentPlayerIndex += 1;
  if (!getCurrentPlayer(room)) {
    room.status = 'finished';
    room.timerEndsAt = null;
  } else {
    resetTimer(room, now);
  }
}

function applySale(room, player, now = Date.now()) {
  const team = room.teams.find((candidate) => candidate.id === player.highestBidder);
  if (!team) {
    throw new Error('The highest-bidding team no longer exists in this room.');
  }

  const salePrice = roundCrore(player.currentBid);
  team.purse = roundCrore(team.purse - salePrice);
  team.squad.push({ ...player, status: 'sold', soldFor: salePrice });
  player.status = 'sold';
  player.soldFor = salePrice;

  room.lastSale = {
    playerId: player.id,
    playerName: player.name,
    teamId: team.id,
    teamKey: team.teamKey,
    teamName: team.name,
    price: salePrice,
    soldAt: now,
  };

  moveToNextPlayer(room, now);
}

function applySkip(room, player, now = Date.now()) {
  player.status = 'unsold';
  moveToNextPlayer(room, now);
}

/**
 * Resolves an expired player timer lazily so serverless environments do not
 * depend on a background setInterval loop.
 */
async function resolveExpiredTimer(room, now = Date.now()) {
  if (!room || room.status !== 'live' || !room.timerEndsAt || room.timerEndsAt > now) {
    return room;
  }

  const expectedVersion = room.version || 1;
  const player = getCurrentPlayer(room);
  if (!player) {
    room.status = 'finished';
    room.timerEndsAt = null;
  } else if (player.highestBidder) {
    applySale(room, player, now);
  } else {
    applySkip(room, player, now);
  }

  const result = await storage.updateRoom(room, expectedVersion);
  if (result.updated) return result.room;
  if (result.notFound) return null;
  return storage.getRoom(room.code);
}

async function loadRoomAndResolveExpiry(code) {
  const room = await storage.getRoom(code);
  if (!room) return null;
  return resolveExpiredTimer(room);
}

async function mutateRoom(code, mutator, { retryOnConflict = true } = {}) {
  const attempts = retryOnConflict ? MAX_CAS_RETRIES : 1;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const room = await loadRoomAndResolveExpiry(code);
    if (!room) throw new Error('Room not found.');

    const expectedVersion = room.version || 1;
    const resultValue = mutator(room);

    const saved = await storage.updateRoom(room, expectedVersion);
    if (saved.updated) {
      return { room: saved.room, value: resultValue };
    }
    if (saved.notFound) {
      throw new Error('Room not found.');
    }
  }

  throw new Error('Another update just landed. Please try again.');
}

async function initialize() {
  return storage.initialize();
}

async function createRoom({ hostName, roomCode: requestedCode }) {
  const code = String(requestedCode || '')
    .trim()
    .toUpperCase();
  if (!/^[A-Z0-9]{4,8}$/.test(code)) {
    throw new Error('Room code must be 4-8 letters or numbers.');
  }

  const hostId = crypto.randomUUID();
  const room = {
    code,
    hostId,
    hostName: String(hostName || '').trim() || 'Auctioneer',
    status: 'waiting',
    purse: DEFAULT_PURSE_CRORE,
    players: players.map((player) => ({ ...player, status: 'upcoming' })),
    currentPlayerIndex: 0,
    timerEndsAt: null,
    teams: [],
    lastSale: null,
  };

  return storage.createRoom(room);
}

async function getRoom(code) {
  return loadRoomAndResolveExpiry(code);
}

async function deleteRoom(code, hostId) {
  const room = await storage.getRoom(code);
  if (!room) throw new Error('Room not found.');
  if (!hostId || hostId !== room.hostId) {
    throw new Error('Only the host can delete this auction room.');
  }
  const deleted = await storage.deleteRoom(room.code);
  if (!deleted) {
    throw new Error('The auction room could not be deleted.');
  }
}

async function addTeam(code, { playerName, teamKey, retainedPlayerIds }) {
  const { room, value: team } = await mutateRoom(code, (draft) => {
    if (draft.status !== 'waiting') {
      throw new Error('This auction has already started.');
    }
    if (draft.teams.length >= 3) {
      throw new Error('A room can have up to 3 teams.');
    }

    const selectedTeam = getTeamConfig(teamKey);
    if (!selectedTeam) {
      throw new Error('Choose a valid team before joining.');
    }
    if (draft.teams.some((candidate) => candidate.teamKey === selectedTeam.key)) {
      throw new Error(`${selectedTeam.name} is already taken in this room.`);
    }

    const retainedPlayers = getSelectedPlayers(retainedPlayerIds, selectedTeam.key);
    const retainedCost = getRetainedCost(retainedPlayers);
    if (retainedCost > DEFAULT_PURSE_CRORE) {
      throw new Error('The selected retained players cost more than the 100 crore purse.');
    }

    const reservedIds = new Set(
      draft.teams.flatMap((roomTeam) => roomTeam.squad.map((player) => player.id)),
    );
    if (retainedPlayers.some((player) => reservedIds.has(player.id))) {
      throw new Error(
        'One or more selected players are already retained by another team in this room.',
      );
    }

    const retainedIds = new Set(retainedPlayers.map((player) => player.id));
    const newTeam = {
      id: crypto.randomUUID(),
      teamKey: selectedTeam.key,
      name: selectedTeam.name,
      owner: String(playerName || '').trim() || 'Player',
      purse: roundCrore(DEFAULT_PURSE_CRORE - retainedCost),
      squad: retainedPlayers.map((player) => ({ ...player, status: 'retained' })),
    };

    draft.players = draft.players.filter((player) => !retainedIds.has(player.id));
    draft.teams.push(newTeam);
    return newTeam;
  });

  return { room, team };
}

function assertHost(room, hostId, message) {
  if (!hostId || hostId !== room.hostId) {
    throw new Error(message);
  }
}

async function startAuction(code, { hostId }) {
  const { room } = await mutateRoom(code, (draft) => {
    assertHost(draft, hostId, 'Only the host can start the auction.');
    if (draft.status !== 'waiting') {
      throw new Error('The auction is not waiting to start.');
    }
    if (draft.teams.length < 2) {
      throw new Error('At least 2 teams are needed to start.');
    }
    draft.status = 'live';
    if (typeof draft.currentPlayerIndex !== 'number' || draft.currentPlayerIndex < 0) {
      draft.currentPlayerIndex = 0;
    }
    resetTimer(draft);
  });
  return room;
}

async function stopAuction(code, { hostId }) {
  const { room } = await mutateRoom(code, (draft) => {
    assertHost(draft, hostId, 'Only the host can stop the auction.');
    if (draft.status !== 'live') {
      throw new Error('The auction is not currently live.');
    }
    draft.status = 'waiting';
    draft.timerEndsAt = null;
    const player = getCurrentPlayer(draft);
    if (player) {
      delete player.currentBid;
      delete player.highestBidder;
    }
  });
  return room;
}

async function placeBid(code, { teamId, amount }) {
  const { room } = await mutateRoom(
    code,
    (draft) => {
      const player = getCurrentPlayer(draft);
      const team = draft.teams.find((candidate) => candidate.id === teamId);
      const bidAmount = roundCrore(amount);

      if (draft.status !== 'live') {
        throw new Error('The auction is not live.');
      }
      if (!player) {
        throw new Error('There are no more players in this auction.');
      }
      if (!team) {
        throw new Error('Team not found in this room.');
      }
      if (player.highestBidder === team.id) {
        throw new Error('You already hold the highest bid.');
      }

      const minBid = roundCrore((player.currentBid || player.basePrice) + BID_INCREMENT_CRORE);
      if (!Number.isFinite(bidAmount) || bidAmount < minBid) {
        throw new Error(`Bid must be at least ${minBid} cr.`);
      }
      if (bidAmount > team.purse) {
        throw new Error('Your team does not have enough purse.');
      }

      player.currentBid = bidAmount;
      player.highestBidder = team.id;
      resetTimer(draft);
    },
    { retryOnConflict: false },
  );
  return room;
}

async function sellCurrentPlayer(code, { hostId }) {
  const { room } = await mutateRoom(code, (draft) => {
    assertHost(draft, hostId, 'Only the host can sell players.');
    if (draft.status !== 'live') {
      throw new Error('The auction is not live.');
    }
    const player = getCurrentPlayer(draft);
    if (!player) {
      throw new Error('There are no more players in this auction.');
    }
    if (!player.highestBidder) {
      throw new Error('A player needs at least one bid before being sold.');
    }
    applySale(draft, player);
  });
  return room;
}

async function skipCurrentPlayer(code, { hostId }) {
  const { room } = await mutateRoom(code, (draft) => {
    assertHost(draft, hostId, 'Only the host can skip players.');
    if (draft.status !== 'live') {
      throw new Error('The auction is not live.');
    }
    const player = getCurrentPlayer(draft);
    if (!player) {
      throw new Error('There are no more players in this auction.');
    }
    applySkip(draft, player);
  });
  return room;
}

function publicRoom(room) {
  if (!room) return null;
  const { hostId: _hostId, ...safeRoom } = room;
  return {
    ...safeRoom,
    currentPlayer: getCurrentPlayer(room),
    players: room.players.map(({ currentBid, highestBidder, ...player }) => ({
      ...player,
      ...(currentBid ? { currentBid } : {}),
      ...(highestBidder ? { highestBidder } : {}),
    })),
  };
}

module.exports = {
  addTeam,
  createRoom,
  deleteRoom,
  getRoom,
  getStorageMode: storage.getStorageMode,
  initialize,
  placeBid,
  publicRoom,
  sellCurrentPlayer,
  skipCurrentPlayer,
  startAuction,
  stopAuction,
};
