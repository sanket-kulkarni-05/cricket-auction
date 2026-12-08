import { useEffect, useMemo, useRef, useState } from 'react';
import './App.css';

const API_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const money = (value) => `${Number(value || 0).toFixed(1)} cr`;

// IPL team color themes
const TEAM_THEMES = {
  RCB: { primary: '#D4102A', secondary: '#FFD700', name: 'Royal Challengers Bengaluru' },
  CSK: { primary: '#F5C800', secondary: '#0056A2', name: 'Chennai Super Kings' },
  MI: { primary: '#004BA0', secondary: '#57C5F7', name: 'Mumbai Indians' },
  KKR: { primary: '#3A225D', secondary: '#B3A123', name: 'Kolkata Knight Riders' },
  DC: { primary: '#17479E', secondary: '#00AAD2', name: 'Delhi Capitals' },
  PBKS: { primary: '#ED1B24', secondary: '#D4AF37', name: 'Punjab Kings' },
  RR: { primary: '#E8508A', secondary: '#1C5BC0', name: 'Rajasthan Royals' },
  SRH: { primary: '#FF6D2D', secondary: '#000000', name: 'Sunrisers Hyderabad' },
  GT: { primary: '#1C1C58', secondary: '#B0C4DE', name: 'Gujarat Titans' },
  LSG: { primary: '#5E2D91', secondary: '#C2A84B', name: 'Lucknow Super Giants' },
};

function SoldAnimation({ soldInfo, onDone }) {
  const canvasRef = useRef(null);
  const { primary, secondary } = TEAM_THEMES[soldInfo?.teamKey] || {
    primary: '#D7ED62',
    secondary: '#ffffff',
  };
  const onDoneRef = useRef(onDone);

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const particles = Array.from({ length: 120 }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height - canvas.height,
      size: Math.random() * 10 + 4,
      speedX: (Math.random() - 0.5) * 5,
      speedY: Math.random() * 6 + 3,
      color: Math.random() > 0.5 ? primary : secondary,
      rotation: Math.random() * 360,
      rotSpeed: (Math.random() - 0.5) * 6,
      shape: Math.random() > 0.5 ? 'rect' : 'circle',
      opacity: 1,
    }));

    let frame = 0;
    let raf;

    function draw() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      frame++;
      const fadeStart = 90;
      particles.forEach((p) => {
        p.x += p.speedX;
        p.y += p.speedY;
        p.rotation += p.rotSpeed;
        if (frame > fadeStart) p.opacity = Math.max(0, 1 - (frame - fadeStart) / 60);

        ctx.save();
        ctx.globalAlpha = p.opacity;
        ctx.translate(p.x + p.size / 2, p.y + p.size / 2);
        ctx.rotate((p.rotation * Math.PI) / 180);
        ctx.fillStyle = p.color;
        if (p.shape === 'rect') {
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.5);
        } else {
          ctx.beginPath();
          ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        if (p.y > canvas.height) {
          p.y = -p.size;
          p.x = Math.random() * canvas.width;
        }
      });
      if (frame < 150) {
        raf = requestAnimationFrame(draw);
      } else {
        onDoneRef.current?.();
      }
    }

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [primary, secondary, soldInfo]);

  return (
    <div
      className="sold-overlay"
      style={{ '--team-primary': primary, '--team-secondary': secondary }}
    >
      <canvas ref={canvasRef} className="sold-canvas" />
      <div className="sold-banner">
        <span className="sold-word">SOLD!</span>
        <strong className="sold-player-name">{soldInfo?.playerName}</strong>
        <span className="sold-team-name">to {soldInfo?.teamName}</span>
        <em className="sold-price">{money(soldInfo?.price)}</em>
      </div>
    </div>
  );
}

function App() {
  const [room, setRoom] = useState(null);
  const [teamId, setTeamId] = useState('');
  const [hostId, setHostId] = useState('');
  const [isHost, setIsHost] = useState(false);
  const [setupMode, setSetupMode] = useState('host'); // 'host' | 'join'

  // Host setup states
  const [hostName, setHostName] = useState('');
  const [hostRoomCode, setHostRoomCode] = useState('');

  // Team join setup states
  const [roomCode, setRoomCode] = useState('');
  const [playerName, setPlayerName] = useState('');
  const [teamKey, setTeamKey] = useState('');
  const [retainedPlayerIds, setRetainedPlayerIds] = useState([]);

  // Shared catalogs & live state
  const [teams, setTeams] = useState([]);
  const [retentionPlayers, setRetentionPlayers] = useState([]);
  const [customBid, setCustomBid] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [secondsRemaining, setSecondsRemaining] = useState(0);
  const [teamsLoading, setTeamsLoading] = useState(true);
  const [teamsError, setTeamsError] = useState('');
  const [route, setRoute] = useState(window.location.pathname || '/');
  const [queueRole, setQueueRole] = useState('All');
  const [queueSearch, setQueueSearch] = useState('');
  const [soldAnimation, setSoldAnimation] = useState(null);
  const prevRoomRef = useRef(null);

  const selectedTeam = teams.find((team) => team.key === teamKey);
  const availableRetentionPlayers = retentionPlayers.filter((player) => player.team === teamKey);

  const selectedRetentionCost = useMemo(() => {
    return retainedPlayerIds.reduce((sum, id) => {
      const player = retentionPlayers.find((p) => p.id === id);
      return sum + (player?.basePrice || 0);
    }, 0);
  }, [retainedPlayerIds, retentionPlayers]);

  const currentPlayer = room?.currentPlayer;
  const activeRoomCode = room?.code;
  const myTeam = room?.teams.find((team) => team.id === teamId);
  const highestBidder = room?.teams.find((team) => team.id === currentPlayer?.highestBidder);
  const currentBid = currentPlayer?.currentBid || currentPlayer?.basePrice || 0;
  const nextBid = Number((currentBid + 0.2).toFixed(1));
  const soldPlayers = room?.players.filter((player) => player.status === 'sold') || [];
  const upcomingPlayers = room?.players.filter((player) => player.status === 'upcoming') || [];
  const canBid =
    room?.status === 'live' &&
    myTeam &&
    currentPlayer &&
    myTeam.purse >= nextBid &&
    currentPlayer?.highestBidder !== teamId;

  const roomHeadline = useMemo(() => {
    if (room?.status === 'waiting') return 'Waiting for teams';
    if (room?.status === 'finished') return 'Auction complete';
    return 'Live auction';
  }, [room]);

  const navigate = (path) => {
    window.history.pushState({}, '', path);
    setRoute(path);
  };

  useEffect(() => {
    const handlePopState = () => setRoute(window.location.pathname || '/');
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const loadTeams = async () => {
    setTeamsLoading(true);
    setTeamsError('');
    try {
      const response = await fetch(`${API_URL}/api/teams`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Could not load teams.');
      setTeams(data.teams || []);
      setRetentionPlayers(data.players || []);
    } catch {
      setTeamsError('Could not load the team list. Start the backend, then retry.');
    } finally {
      setTeamsLoading(false);
    }
  };

  useEffect(() => {
    loadTeams();
  }, []);

  useEffect(() => {
    const savedCode = window.sessionStorage.getItem('cricketAuction.roomCode');
    if (!savedCode) return;

    const restoreRoom = async () => {
      try {
        const response = await fetch(`${API_URL}/api/rooms/${savedCode}`);
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Saved room is unavailable.');
        // oxlint-disable-next-line react/set-state-in-effect -- Restore the session after reading persisted browser state.
        setRoom(data.room);
        const savedTeamId = window.sessionStorage.getItem('cricketAuction.teamId') || '';
        const savedHostId = window.sessionStorage.getItem('cricketAuction.hostId') || '';
        const savedIsHost = window.sessionStorage.getItem('cricketAuction.isHost') === 'true';

        setTeamId(savedTeamId);
        setHostId(savedHostId);
        setIsHost(
          Boolean(
            (savedHostId && data.room.hostId && savedHostId === data.room.hostId) ||
            (savedIsHost && !savedTeamId),
          ),
        );
      } catch {
        window.sessionStorage.removeItem('cricketAuction.roomCode');
        window.sessionStorage.removeItem('cricketAuction.teamId');
        window.sessionStorage.removeItem('cricketAuction.hostId');
        window.sessionStorage.removeItem('cricketAuction.isHost');
      }
    };

    restoreRoom();
  }, []);

  // Detect when a player just got sold and trigger the animation
  useEffect(() => {
    if (!room) return;
    const prev = prevRoomRef.current;
    if (!prev) {
      prevRoomRef.current = room;
      return;
    }

    const prevPlayer = prev.currentPlayer;
    const currPlayer = room.currentPlayer;

    // Player changed AND previous player had a highest bidder = was sold
    if (prevPlayer && prevPlayer.id !== currPlayer?.id && prevPlayer.highestBidder) {
      const soldTeam =
        room.teams.find((t) => t.id === prevPlayer.highestBidder) ||
        prev.teams.find((t) => t.id === prevPlayer.highestBidder);
      setSoldAnimation({
        playerName: prevPlayer.name,
        teamName: soldTeam?.name || 'Unknown Team',
        teamKey: soldTeam?.teamKey || '',
        price: prevPlayer.currentBid,
      });
    }

    prevRoomRef.current = room;
  }, [room]);

  useEffect(() => {
    if (!activeRoomCode) return undefined;
    let active = true;
    const refreshRoom = async () => {
      try {
        const response = await fetch(`${API_URL}/api/rooms/${activeRoomCode}`);
        const data = await response.json();
        if (active && response.ok) setRoom(data.room);
      } catch {
        // Keep the last known room state and retry on the next poll.
      }
    };
    const timer = window.setInterval(refreshRoom, 1200);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [activeRoomCode]);

  useEffect(() => {
    const updateTimer = () => {
      if (!room?.timerEndsAt) {
        setSecondsRemaining(0);
        return;
      }
      setSecondsRemaining(Math.max(0, Math.ceil((room.timerEndsAt - Date.now()) / 1000)));
    };

    updateTimer();
    if (!room?.timerEndsAt) return undefined;
    const timer = setInterval(updateTimer, 200);
    return () => clearInterval(timer);
  }, [room?.timerEndsAt]);

  const generateRandomCode = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let result = '';
    for (let i = 0; i < 6; i++) {
      result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setHostRoomCode(result);
    setError('');
  };

  const submitCreateRoom = async (event) => {
    event.preventDefault();
    setError('');
    setNotice('');
    const code = hostRoomCode.trim().toUpperCase();
    if (!code) {
      setError('Choose a room code to continue (4 to 8 letters or numbers).');
      return;
    }
    if (!/^[A-Z0-9]{4,8}$/.test(code)) {
      setError('Room code must be 4 to 8 letters or numbers.');
      return;
    }

    try {
      const response = await fetch(`${API_URL}/api/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hostName: hostName.trim() || 'Auctioneer',
          roomCode: code,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Could not create room.');

      setRoom(data.room);
      setIsHost(true);
      setHostId(data.hostId || data.room.hostId || '');
      setTeamId('');
      window.sessionStorage.setItem('cricketAuction.roomCode', data.room.code);
      window.sessionStorage.setItem('cricketAuction.hostId', data.hostId || data.room.hostId || '');
      window.sessionStorage.setItem('cricketAuction.isHost', 'true');
      window.sessionStorage.removeItem('cricketAuction.teamId');
      setNotice(`Room ${data.room.code} created! Share this code with teams to join.`);
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const submitJoinRoom = async (event) => {
    event.preventDefault();
    setError('');
    setNotice('');
    const code = roomCode.trim().toUpperCase();
    if (!code) {
      setError('Enter a room code to join.');
      return;
    }
    if (!playerName.trim() || !teamKey) {
      setError('Add your name and choose a franchise to join.');
      return;
    }

    try {
      const response = await fetch(`${API_URL}/api/rooms/${code}/teams`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playerName: playerName.trim(),
          teamKey,
          retainedPlayerIds,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Could not join room.');

      setRoom(data.room);
      setTeamId(data.team.id);
      setIsHost(false);
      setHostId('');
      window.sessionStorage.setItem('cricketAuction.roomCode', data.room.code);
      window.sessionStorage.setItem('cricketAuction.teamId', data.team.id);
      window.sessionStorage.setItem('cricketAuction.isHost', 'false');
      window.sessionStorage.removeItem('cricketAuction.hostId');
      setNotice(`You joined room ${data.room.code} as ${data.team.name}.`);
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const toggleRetainedPlayer = (playerId) => {
    setError('');
    setRetainedPlayerIds((currentIds) => {
      if (currentIds.includes(playerId)) return currentIds.filter((id) => id !== playerId);
      if (currentIds.length >= 6) {
        setError('You can retain up to 6 players.');
        return currentIds;
      }
      return [...currentIds, playerId];
    });
  };

  const emitAuctionAction = async (action, payload = {}) => {
    if (!room) return;
    setError('');
    try {
      const response = await fetch(`${API_URL}/api/rooms/${room.code}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, hostId, ...payload }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Could not update the auction.');
      setRoom(data.room);
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const leaveRoom = () => {
    window.sessionStorage.removeItem('cricketAuction.roomCode');
    window.sessionStorage.removeItem('cricketAuction.teamId');
    window.sessionStorage.removeItem('cricketAuction.hostId');
    window.sessionStorage.removeItem('cricketAuction.isHost');
    setRoom(null);
    setTeamId('');
    setHostId('');
    setIsHost(false);
    setError('');
    setNotice('');
    setRoute('/');
  };

  const deleteRoom = async () => {
    if (
      !isHost ||
      !room ||
      !window.confirm(`Delete auction room ${room.code}? This cannot be undone.`)
    )
      return;
    setError('');
    try {
      const response = await fetch(`${API_URL}/api/rooms/${room.code}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hostId, teamId }),
      });
      const data = response.status === 204 ? {} : await response.json();
      if (!response.ok) throw new Error(data.message || 'Could not delete the auction room.');
      leaveRoom();
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const stopAuction = () => {
    if (
      !window.confirm(
        'Stop the auction? The current player bid will be reset. You can restart afterwards.',
      )
    )
      return;
    emitAuctionAction('stop');
  };

  const placeBid = () => {
    const amount = Number(customBid || nextBid);
    emitAuctionAction('bid', { teamId, amount });
    setCustomBid('');
  };

  if (!room)
    return (
      <main className="setup-page">
        <div className="setup-intro">
          <p className="eyebrow">Cricket auction simulator</p>
          <h1>
            Build your XI.
            <br />
            <span>Own the room.</span>
          </h1>
          <p className="intro-copy">
            A real-time auction table for 2-3 teams. The host creates the room, controls the auction
            flow, and decides the room code while teams join to bid.
          </p>
          <div className="intro-stats">
            <span>
              <strong>02-03</strong> teams per room
            </span>
            <span>
              <strong>100 cr</strong> team purse
            </span>
          </div>
        </div>

        <section className="setup-panel">
          <div className="panel-tabs">
            <button
              type="button"
              className={`panel-tab ${setupMode === 'host' ? 'active' : ''}`}
              onClick={() => {
                setSetupMode('host');
                setError('');
                setNotice('');
              }}
            >
              Host Auction
            </button>
            <button
              type="button"
              className={`panel-tab ${setupMode === 'join' ? 'active' : ''}`}
              onClick={() => {
                setSetupMode('join');
                setError('');
                setNotice('');
              }}
            >
              Join as Team
            </button>
          </div>

          {setupMode === 'host' ? (
            <>
              <div className="panel-topline">
                <span className="live-dot" /> Auction Host Setup
              </div>
              <h2>Create auction room</h2>
              <p className="muted">
                As the auction host, you decide the room code and control the auction (start, stop,
                sell, skip). You do not manage a squad or place bids.
              </p>
              <form onSubmit={submitCreateRoom}>
                <label>
                  Host / Auctioneer name
                  <input
                    value={hostName}
                    onChange={(event) => setHostName(event.target.value)}
                    placeholder="e.g. Auction Master"
                  />
                </label>

                <label>
                  Decide room code
                  <div className="code-input-group">
                    <input
                      value={hostRoomCode}
                      onChange={(event) =>
                        setHostRoomCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                      }
                      placeholder="e.g. FINAL26"
                      maxLength="8"
                    />
                    <button
                      type="button"
                      className="code-generate-btn"
                      onClick={generateRandomCode}
                    >
                      Random code
                    </button>
                  </div>
                  <small className="input-hint">
                    4 to 8 letters or numbers. Others will join using this code.
                  </small>
                </label>

                <div className="host-badge-info">
                  Host powers: Decide the room code, start &amp; stop the auction, hammer sales, and
                  skip players.
                </div>

                <button className="primary-button" type="submit">
                  Create room as host <span>-&gt;</span>
                </button>
              </form>

              <div className="switch-mode-box">
                Want to join an existing auction instead?
                <button
                  type="button"
                  className="link-button"
                  onClick={() => {
                    setSetupMode('join');
                    setError('');
                    setNotice('');
                  }}
                >
                  Join as team
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="panel-topline">
                <span className="live-dot" /> Team Registration
              </div>
              <h2>Join auction table</h2>
              <p className="muted">
                Enter the room code provided by your host, choose your franchise, and draft your
                squad.
              </p>
              <form onSubmit={submitJoinRoom}>
                <label>
                  Room code
                  <input
                    value={roomCode}
                    onChange={(event) =>
                      setRoomCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                    }
                    placeholder="e.g. FINAL26"
                    maxLength="8"
                  />
                </label>

                <label>
                  Your name / Team owner
                  <input
                    value={playerName}
                    onChange={(event) => setPlayerName(event.target.value)}
                    placeholder="e.g. Aakash"
                  />
                </label>

                <label>
                  Choose your franchise
                  <select
                    value={teamKey}
                    onChange={(event) => {
                      setTeamKey(event.target.value);
                      setRetainedPlayerIds([]);
                      setError('');
                    }}
                    disabled={teamsLoading}
                  >
                    <option value="">
                      {teamsLoading ? 'Loading franchises...' : 'Select a franchise'}
                    </option>
                    {teams.map((team) => (
                      <option value={team.key} key={team.key}>
                        {team.shortName} - {team.name}
                      </option>
                    ))}
                  </select>
                </label>

                {selectedTeam && (
                  <div className="retention-picker">
                    <div className="retention-picker-heading">
                      <div>
                        <span className="eyebrow">Optional squad setup</span>
                        <strong>Select retained players for {selectedTeam.shortName}</strong>
                      </div>
                      <span>{retainedPlayerIds.length} / 6 selected</span>
                    </div>
                    <div className="retention-player-grid">
                      {availableRetentionPlayers.map((player) => (
                        <button
                          type="button"
                          className={`retention-player ${retainedPlayerIds.includes(player.id) ? 'selected' : ''}`}
                          key={player.id}
                          onClick={() => toggleRetainedPlayer(player.id)}
                        >
                          <span className="retention-check">
                            {retainedPlayerIds.includes(player.id) ? 'OK' : '+'}
                          </span>
                          <span>
                            <strong>{player.name}</strong>
                            <small>
                              {player.role} / {player.country}
                            </small>
                          </span>
                          <em>{money(player.basePrice)}</em>
                        </button>
                      ))}
                    </div>
                    <p>Capped players cost 2 cr and uncapped cost 20 lakh from the 100 cr purse.</p>
                  </div>
                )}

                <label>
                  Starting purse
                  <input
                    type="text"
                    value={
                      selectedRetentionCost > 0
                        ? `${(100 - selectedRetentionCost).toFixed(1)} cr (100 cr - ${selectedRetentionCost.toFixed(1)} cr retained)`
                        : '100.0 cr'
                    }
                    readOnly
                  />
                </label>

                <button
                  className="primary-button"
                  type="submit"
                  disabled={teamsLoading || !teams.length}
                >
                  Join auction table <span>-&gt;</span>
                </button>
              </form>

              <div className="switch-mode-box">
                Want to create a room as host instead?
                <button
                  type="button"
                  className="link-button"
                  onClick={() => {
                    setSetupMode('host');
                    setError('');
                    setNotice('');
                  }}
                >
                  Host an auction
                </button>
              </div>
            </>
          )}

          {teamsError && (
            <div className="teams-error">
              <p>{teamsError}</p>
              <button className="secondary-button" type="button" onClick={loadTeams}>
                Retry team list
              </button>
            </div>
          )}

          {error && <p className="error-message">{error}</p>}
          {notice && (
            <p className="notice-bar" style={{ marginTop: '16px' }}>
              {notice}
            </p>
          )}
        </section>
      </main>
    );

  if (route !== '/') {
    const detailTitle =
      route === '/queue' ? 'Player queue' : route === '/squad' ? 'My squad' : 'Teams & budgets';
    const normalizedQueueSearch = queueSearch.trim().toLowerCase();
    const filteredQueuePlayers = room.players.filter((player) => {
      const matchesRole = queueRole === 'All' || player.role === queueRole;
      const searchableText = `${player.name} ${player.role} ${player.country}`.toLowerCase();
      return (
        matchesRole && (!normalizedQueueSearch || searchableText.includes(normalizedQueueSearch))
      );
    });
    const queueContent = filteredQueuePlayers.map((player) => (
      <div
        className={`queue-item ${player.id === currentPlayer?.id ? 'active' : ''} ${player.status === 'sold' ? 'sold' : ''}`}
        key={player.id}
      >
        <div className="queue-avatar">
          {player.name
            .split(' ')
            .map((part) => part[0])
            .join('')}
        </div>
        <div>
          <strong>{player.name}</strong>
          <span>
            {player.role} / {player.country}
          </span>
        </div>
        <em>
          {player.status === 'sold'
            ? 'sold'
            : player.id === currentPlayer?.id
              ? 'on now'
              : money(player.basePrice)}
        </em>
      </div>
    ));

    return (
      <main className="auction-page">
        <header className="topbar">
          <button className="brand-mark brand-button" onClick={() => navigate('/')}>
            <span className="brand-ball" />
            AUCTION / 01
          </button>
          <nav className="main-nav">
            <button onClick={() => navigate('/')}>Auction</button>
            <button
              className={route === '/queue' ? 'active' : ''}
              onClick={() => navigate('/queue')}
            >
              Player queue
            </button>
            {!isHost && (
              <button
                className={route === '/squad' ? 'active' : ''}
                onClick={() => navigate('/squad')}
              >
                My squad
              </button>
            )}
            <button
              className={route === '/teams' ? 'active' : ''}
              onClick={() => navigate('/teams')}
            >
              Teams &amp; budgets
            </button>
          </nav>
          <div className="topbar-right">
            <div className="room-meta">
              <span className="muted">ROOM</span>
              <strong>{room.code}</strong>
            </div>
            <div className="connection-state">
              <span className="live-dot" /> {room.status === 'live' ? 'Live' : room.status}
            </div>
            <button className="secondary-button" onClick={leaveRoom}>
              {isHost ? 'Exit room' : 'Leave room'}
            </button>
            {isHost && (
              <button className="secondary-button" onClick={deleteRoom}>
                Delete room
              </button>
            )}
          </div>
        </header>

        <div className="auction-heading">
          <div>
            <p className="eyebrow">Room details</p>
            <h1>{detailTitle}</h1>
          </div>
          <div className="host-note">
            {isHost ? (
              <>
                <strong>Auction Host</strong> ({room.hostName || 'Auctioneer'})<br />
                <span>Managing auction &bull; {room.teams.length}/3 teams connected</span>
              </>
            ) : (
              <>
                Playing as <strong>{myTeam?.name || 'team'}</strong> ({myTeam?.owner})<br />
                <span>{room.teams.length}/3 teams connected</span>
              </>
            )}
          </div>
        </div>

        {error && <div className="error-bar">{error}</div>}

        {route === '/queue' && (
          <section className="detail-page">
            <div className="detail-heading">
              <p className="eyebrow">Live auction list</p>
              <span className="detail-count">{upcomingPlayers.length} left</span>
            </div>
            <label className="queue-search">
              <span>Search players</span>
              <input
                value={queueSearch}
                onChange={(event) => setQueueSearch(event.target.value)}
                placeholder="Search by player name"
                aria-label="Search players"
              />
            </label>
            <div className="role-filters">
              {['All', 'Batter', 'Bowler', 'All-rounder', 'Wicket-Keeper'].map((role) => (
                <button
                  className={queueRole === role ? 'active' : ''}
                  key={role}
                  onClick={() => setQueueRole(role)}
                >
                  {role}
                </button>
              ))}
            </div>
            <div className="queue-list queue-list-scroll">
              {queueContent.length ? (
                queueContent
              ) : (
                <p className="queue-empty">No players found. Try another search.</p>
              )}
            </div>
            <div className="sales-summary">
              <div>
                <span>Players sold</span>
                <strong>{soldPlayers.length}</strong>
              </div>
              <div>
                <span>Total spent</span>
                <strong>
                  {money(soldPlayers.reduce((sum, player) => sum + (player.soldFor || 0), 0))}
                </strong>
              </div>
            </div>
          </section>
        )}

        {route === '/squad' && (
          <section className="detail-page">
            <div className="detail-heading">
              <p className="eyebrow">{isHost ? 'Host view' : 'Your team'}</p>
              <span className="detail-count">
                {isHost
                  ? `${room.teams.length} teams in room`
                  : `${myTeam?.squad.length || 0} players`}
              </span>
            </div>
            {isHost ? (
              <div className="empty-stage" style={{ marginTop: '20px' }}>
                <span>AUCTIONEER DESK</span>
                <h2>You are the Auction Host</h2>
                <p style={{ color: '#abb0a5', marginTop: '10px' }}>
                  The host does not manage a squad. You can monitor all teams and their acquired
                  squads under the{' '}
                  <button
                    className="link-button"
                    style={{ color: 'var(--lime)' }}
                    onClick={() => navigate('/teams')}
                  >
                    Teams &amp; budgets
                  </button>{' '}
                  tab.
                </p>
              </div>
            ) : (
              <>
                <div className="profile-strip">
                  <div>
                    <span className="eyebrow">Playing as</span>
                    <strong>{myTeam?.name || 'No team'}</strong>
                  </div>
                  <div>
                    <span className="eyebrow">Available purse</span>
                    <strong>{money(myTeam?.purse)}</strong>
                  </div>
                </div>
                <div className="squad-grid">
                  {(myTeam?.squad || []).map((player) => (
                    <article className="squad-player" key={player.id}>
                      <div className="queue-avatar">
                        {player.name
                          .split(' ')
                          .map((part) => part[0])
                          .join('')}
                      </div>
                      <div>
                        <strong>{player.name}</strong>
                        <span>
                          {player.role} / {player.country}
                        </span>
                      </div>
                      <em>{player.status === 'retained' ? 'retained' : money(player.soldFor)}</em>
                    </article>
                  ))}
                </div>
              </>
            )}
          </section>
        )}

        {route === '/teams' && (
          <section className="detail-page">
            <div className="detail-heading">
              <p className="eyebrow">Room overview</p>
              <span className="detail-count">{room.teams.length} / 3 teams</span>
            </div>
            {room.teams.length === 0 ? (
              <div className="empty-teams-notice">
                <p>
                  No teams have joined room <strong>{room.code}</strong> yet.
                </p>
                <p>
                  Teams can join from the home screen using code <strong>{room.code}</strong>.
                </p>
              </div>
            ) : (
              <div className="budget-grid">
                {room.teams.map((team, index) => (
                  <article
                    className={`budget-card ${team.id === teamId ? 'is-mine' : ''}`}
                    key={team.id}
                  >
                    <span className="team-number">0{index + 1}</span>
                    <div>
                      <h2>{team.name}</h2>
                      <p>{team.owner}</p>
                    </div>
                    <div className="budget-value">
                      <span>Available purse</span>
                      <strong>{money(team.purse)}</strong>
                    </div>
                    <div className="squad-line">
                      <span>{team.squad.length} in squad</span>
                      <span>{team.id === currentPlayer?.highestBidder ? 'bidding' : 'ready'}</span>
                    </div>
                    <div className="team-squad-preview">
                      {team.squad.length ? (
                        team.squad.map((player) => <span key={player.id}>{player.name}</span>)
                      ) : (
                        <span>No players selected yet</span>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
      </main>
    );
  }

  return (
    <main className="auction-page">
      {soldAnimation && (
        <SoldAnimation soldInfo={soldAnimation} onDone={() => setSoldAnimation(null)} />
      )}
      <header className="topbar">
        <button className="brand-mark brand-button" onClick={() => navigate('/')}>
          <span className="brand-ball" />
          AUCTION / 01
        </button>
        <nav className="main-nav">
          <button className="active" onClick={() => navigate('/')}>
            Auction
          </button>
          <button onClick={() => navigate('/queue')}>Player queue</button>
          {!isHost && <button onClick={() => navigate('/squad')}>My squad</button>}
          <button onClick={() => navigate('/teams')}>Teams &amp; budgets</button>
        </nav>
        <div className="topbar-right">
          <div className="room-meta">
            <span className="muted">ROOM</span>
            <strong>{room.code}</strong>
            <button
              className="copy-button"
              onClick={() => navigator.clipboard?.writeText(room.code)}
            >
              copy
            </button>
          </div>
          <div className="connection-state">
            <span className="live-dot" /> {room.status === 'live' ? 'Live' : room.status}
          </div>
          <button className="secondary-button" onClick={leaveRoom}>
            {isHost ? 'Exit room' : 'Leave room'}
          </button>
          {isHost && (
            <button className="secondary-button" onClick={deleteRoom}>
              Delete room
            </button>
          )}
        </div>
      </header>

      <div className="auction-heading">
        <div>
          <p className="eyebrow">{roomHeadline}</p>
          <h1>The Player Room</h1>
        </div>
        <div className="host-note">
          {isHost ? (
            <>
              <strong>Auction Host:</strong> {room.hostName || 'Auctioneer'}
              <br />
              <span>Controlling auction &bull; {room.teams.length}/3 teams connected</span>
            </>
          ) : (
            <>
              Playing as <strong>{myTeam?.name || 'team'}</strong> ({myTeam?.owner})<br />
              <span>{room.teams.length}/3 teams connected</span>
            </>
          )}
        </div>
      </div>

      {notice && <div className="notice-bar">{notice}</div>}
      {error && <div className="error-bar">{error}</div>}

      <section className="room-grid">
        <aside className="teams-column">
          <div className="section-label">
            <span>Teams in room</span>
            <span>{room.teams.length} / 3</span>
          </div>
          <div className="team-list">
            {room.teams.length === 0 ? (
              <div className="empty-teams-notice">
                <p>No teams joined yet.</p>
                <strong>{room.code}</strong>
                <p className="share-hint">Share this room code with players so they can join.</p>
              </div>
            ) : (
              room.teams.map((team, index) => (
                <article
                  className={`team-card ${team.id === teamId ? 'is-mine' : ''}`}
                  key={team.id}
                >
                  <div className="team-number">0{index + 1}</div>
                  <div className="team-details">
                    <strong>{team.name}</strong>
                    <span>{team.owner}</span>
                  </div>
                  <div className="team-purse">
                    <span>purse</span>
                    <strong>{money(team.purse)}</strong>
                  </div>
                  <div className="squad-line">
                    <span>Squad {team.squad.length}</span>
                    <span>
                      {team.id === currentPlayer?.highestBidder ? 'leading bid' : 'ready'}
                    </span>
                  </div>
                </article>
              ))
            )}
          </div>
          <div className="purse-key">
            <span className="key-line" />
            Purse updates after every sale
          </div>
        </aside>

        <section className="player-stage">
          <div className="stage-topline">
            <span>Now on the block</span>
            <span>
              {currentPlayer
                ? `PLAYER ${String(room.currentPlayerIndex + 1).padStart(2, '0')} / ${String(room.players.length).padStart(2, '0')}`
                : 'Auction ended'}
            </span>
          </div>

          {currentPlayer ? (
            <div className="player-card">
              <div className="player-avatar">
                {currentPlayer.name
                  .split(' ')
                  .map((part) => part[0])
                  .join('')}
              </div>
              <div className="player-copy">
                <span className="player-role">
                  {currentPlayer.role} / {currentPlayer.country}
                </span>
                <h2>{currentPlayer.name}</h2>
                <span className="rating">
                  Player rating <strong>{currentPlayer.rating}</strong>
                </span>
              </div>
              <div className="player-price">
                <span>Current bid</span>
                <strong>{money(currentBid)}</strong>
                <small>
                  {highestBidder
                    ? `by ${highestBidder.name}`
                    : `Base ${money(currentPlayer.basePrice)}`}
                </small>
              </div>
            </div>
          ) : (
            <div className="empty-stage">
              <span>FIN</span>
              <h2>The auction is complete.</h2>
            </div>
          )}

          {isHost ? (
            <div className="bid-console host-console">
              <div className="bid-console-heading">
                <div>
                  <span className="eyebrow">Auctioneer Desk</span>
                  <h3>Host Control Center</h3>
                </div>
                <div className="timer-box">
                  <span>Time left</span>
                  <strong
                    className={secondsRemaining <= 5 && secondsRemaining > 0 ? 'timer-warning' : ''}
                  >
                    00:{String(secondsRemaining).padStart(2, '0')}
                  </strong>
                </div>
                <div className="available-purse">
                  <span>Leading Bid</span>
                  <strong>
                    {highestBidder
                      ? `${money(currentBid)} (${highestBidder.name})`
                      : currentPlayer
                        ? `Base ${money(currentPlayer.basePrice)}`
                        : 'None'}
                  </strong>
                </div>
              </div>

              <div className="host-controls">
                {room.status === 'waiting' && (
                  <button
                    className="primary-button"
                    disabled={room.teams.length < 2}
                    onClick={() => emitAuctionAction('start')}
                  >
                    {room.currentPlayerIndex > 0 ? 'Resume auction' : 'Start auction'}
                    {room.teams.length < 2 ? ` (${room.teams.length}/2 teams joined)` : ''}{' '}
                    <span>-&gt;</span>
                  </button>
                )}
                {room.status === 'live' && (
                  <>
                    <button className="secondary-button" onClick={() => emitAuctionAction('skip')}>
                      Skip player
                    </button>
                    <button
                      className="dark-button"
                      disabled={!currentPlayer?.highestBidder}
                      onClick={() => emitAuctionAction('sell')}
                    >
                      Sell to highest bidder {highestBidder ? `(${highestBidder.name})` : ''}
                    </button>
                    <button className="stop-button" onClick={stopAuction}>
                      ⏹ Stop auction
                    </button>
                  </>
                )}
                {room.status === 'finished' && (
                  <span className="finished-label">Auction finished. All players called.</span>
                )}
              </div>

              {room.status === 'waiting' && (
                <p className="helper-text">
                  {room.teams.length < 2
                    ? `At least 2 teams must join using room code ${room.code} before you can start the auction.`
                    : `${room.teams.length} teams connected. Click "${room.currentPlayerIndex > 0 ? 'Resume auction' : 'Start auction'}" to begin bidding.`}
                </p>
              )}
              {room.status === 'live' && (
                <p className="helper-text">
                  The timer runs 30s per player and resets on bids. You can sell to the leading
                  bidder, skip, or stop the auction at any time.
                </p>
              )}
            </div>
          ) : (
            <div className="bid-console">
              <div className="bid-console-heading">
                <div>
                  <span className="eyebrow">Your team</span>
                  <h3>{myTeam?.name || 'Observer'}</h3>
                </div>
                <div className="timer-box">
                  <span>Time left</span>
                  <strong
                    className={secondsRemaining <= 5 && secondsRemaining > 0 ? 'timer-warning' : ''}
                  >
                    00:{String(secondsRemaining).padStart(2, '0')}
                  </strong>
                </div>
                <div className="available-purse">
                  <span>Available purse</span>
                  <strong>{money(myTeam?.purse)}</strong>
                </div>
              </div>

              <div className="bid-actions">
                <button
                  className="bid-step"
                  disabled={!canBid}
                  onClick={() => {
                    emitAuctionAction('bid', { teamId, amount: nextBid });
                    setCustomBid('');
                  }}
                >
                  Bid {money(nextBid)} <span>+</span>
                </button>
                <input
                  type="number"
                  min={nextBid}
                  value={customBid}
                  onChange={(event) => setCustomBid(event.target.value)}
                  placeholder="Custom amount"
                  disabled={!canBid}
                />
                <button
                  className="primary-button bid-button"
                  disabled={!canBid || !customBid}
                  onClick={placeBid}
                >
                  Place bid
                </button>
              </div>

              {room.status === 'waiting' && (
                <p className="helper-text">
                  Waiting for host ({room.hostName || 'Auctioneer'}) to start the auction (
                  {room.teams.length}/3 teams connected).
                </p>
              )}
              {room.status === 'live' && currentPlayer?.highestBidder === teamId && (
                <p className="helper-text" style={{ color: '#707b22', fontWeight: 600 }}>
                  You currently hold the highest bid of {money(currentBid)}!
                </p>
              )}
              {room.status === 'live' &&
                !canBid &&
                myTeam &&
                currentPlayer?.highestBidder !== teamId && (
                  <p className="helper-text">
                    Your purse is too low for the next bid, or bidding is closed.
                  </p>
                )}
              {room.status === 'live' && canBid && (
                <p className="helper-text">The timer resets to 30 seconds after every bid.</p>
              )}
            </div>
          )}
        </section>

        <aside className="queue-column">
          <div className="section-label">
            <span>Player queue</span>
            <span>{upcomingPlayers.length} left</span>
          </div>
          <div className="queue-preview">
            <strong>{currentPlayer?.name || 'Auction complete'}</strong>
            <span>{upcomingPlayers.length} players waiting to be called</span>
          </div>
          <button className="secondary-button full-button" onClick={() => navigate('/queue')}>
            Open full player queue <span>-&gt;</span>
          </button>
          <div className="sales-summary">
            <div>
              <span>Players sold</span>
              <strong>{soldPlayers.length}</strong>
            </div>
            <div>
              <span>Total spent</span>
              <strong>
                {money(soldPlayers.reduce((sum, player) => sum + (player.soldFor || 0), 0))}
              </strong>
            </div>
          </div>
        </aside>
      </section>
    </main>
  );
}

export default App;
