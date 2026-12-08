require('dotenv').config();

const cors = require('cors');
const express = require('express');
const players = require('./data/players');
const store = require('./store/auctionStore');
const { getTeamCatalog } = require('./data/teams');

const app = express();
app.use(cors());
app.use(express.json());

let initializePromise;
app.use(async (_request, response, next) => {
  try {
    initializePromise ||= store.initialize();
    await initializePromise;
    next();
  } catch (error) {
    response.status(503).json({ message: error.message });
  }
});

app.get('/api/health', (_request, response) => {
  response.json({ ok: true, service: 'cricket-auction-api' });
});

app.get('/api/teams', (_request, response) => {
  response.json({ teams: getTeamCatalog(), players });
});

app.post('/api/rooms', async (request, response) => {
  try {
    const room = await store.createRoom(request.body || {});
    response.status(201).json({
      room: store.publicRoom(room),
      hostId: room.hostId,
      isHost: true,
    });
  } catch (error) {
    response.status(400).json({ message: error.message });
  }
});

app.get('/api/rooms/:code', async (request, response) => {
  try {
    const room = await store.getRoom(request.params.code);
    if (!room) return response.status(404).json({ message: 'Room not found.' });
    return response.json({ room: store.publicRoom(room) });
  } catch (error) {
    return response.status(500).json({ message: error.message });
  }
});

app.delete('/api/rooms/:code', async (request, response) => {
  try {
    await store.deleteRoom(request.params.code, request.body?.hostId);
    return response.status(204).send();
  } catch (error) {
    const status = error.message.includes('Only the host') ? 403 : 400;
    return response.status(status).json({ message: error.message });
  }
});

app.post('/api/rooms/:code/teams', async (request, response) => {
  try {
    const { room, team } = await store.addTeam(request.params.code, request.body || {});
    return response.status(201).json({ team, room: store.publicRoom(room) });
  } catch (error) {
    const status = error.message === 'Room not found.' ? 404 : 400;
    return response.status(status).json({ message: error.message });
  }
});

app.post('/api/rooms/:code/actions', async (request, response) => {
  const { action, hostId, teamId, amount } = request.body || {};
  const code = request.params.code;

  try {
    let room;
    switch (action) {
      case 'start':
        room = await store.startAuction(code, { hostId });
        break;
      case 'stop':
        room = await store.stopAuction(code, { hostId });
        break;
      case 'sell':
        room = await store.sellCurrentPlayer(code, { hostId });
        break;
      case 'skip':
        room = await store.skipCurrentPlayer(code, { hostId });
        break;
      case 'bid':
        room = await store.placeBid(code, { teamId, amount });
        break;
      default:
        return response.status(400).json({ message: 'Choose a valid auction action.' });
    }

    return response.json({ room: store.publicRoom(room) });
  } catch (error) {
    const status = error.message === 'Room not found.' ? 404 : 400;
    return response.status(status).json({ message: error.message });
  }
});

const port = process.env.PORT || 5000;
if (require.main === module) {
  app.listen(port, () => {
    console.log(`Auction API listening on http://localhost:${port}`);
  });
}

module.exports = app;
