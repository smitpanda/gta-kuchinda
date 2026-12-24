import React, { useEffect, useRef, useState } from 'react';
import nipplejs from 'nipplejs';
import gameLogger from './utils/gameLogger.js';
import { FOOD_MENU } from './game/constants.js';
import { KuchindaGameEngine } from './game/engine.js';
import { GARAGE_CATEGORIES, VEHICLE_PROFILES } from './vehicles/VehicleFactory.js';

const SIGNATURE_SWEETS = [
  { id: 'rosi_gola', name: 'Rosi Gola', emoji: '⚪', price: 50 },
  { id: 'kaju_katli', name: 'Kaju Katli', emoji: '◆', price: 120 },
  { id: 'chena_podi', name: 'Chena Podi', emoji: '🍮', price: 80 },
  { id: 'biri_bara', name: 'Biri Bara', emoji: '🥯', price: 40 },
  { id: 'idli', name: 'Idli', emoji: '🍽️', price: 30 },
];

const INITIAL_HUD = {
  running: false,
  mode: 'delivery',
  cash: 250,
  score: 0,
  streak: 0,
  deliveriesDone: 0,
  energy: 100,
  boost: 100,
  speedKmh: 0,
  vehicleId: 'family_scooter',
  vehicleName: 'Activa (Annapurna Delivery)',
  inVehicle: true,
  isFallen: false,
  isEmergency: false,
  sirenOn: false,
  nearbyVehicleName: null,
  nearHub: true,
  wantedLevel: 0,
  wantedClearSec: 0,
  radioMode: 'mute',
  soundMuted: false,
  timeOfDay: 'day',
  quality: '60 FPS',
  fps: 60,
  turboSec: 0,
  order: null,
  target: { name: 'Shri Annapurna Sweets & Snacks', distance: 0, distanceText: '0 m' },
  toast: null,
  banner: null,
};

function detectTouchDevice() {
  if (typeof window === 'undefined') return false;
  return 'ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth <= 768;
}

class GameErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    gameLogger.logError(error, { source: 'react_error_boundary', componentStack: info?.componentStack });
  }

  render() {
    if (this.state.error) {
      return (
        <div className="title-overlay">
          <div className="title-card" style={{ borderColor: '#ef4444' }}>
            <span className="title-badge" style={{ color: '#fecaca', borderColor: '#ef4444' }}>
              Startup Error
            </span>
            <h1 style={{ fontSize: 26 }}>Unable to Start 3D World</h1>
            <p className="title-desc" style={{ color: '#fecaca', fontFamily: 'ui-monospace, monospace', fontSize: 12 }}>
              {this.state.error?.message || String(this.state.error)}
            </p>
            <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
              Reload Game
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function GameApp() {
  const mountRef = useRef(null);
  const radarRef = useRef(null);
  const logSlotRef = useRef(null);
  const joystickZoneRef = useRef(null);
  const engineRef = useRef(null);

  const [hud, setHud] = useState(INITIAL_HUD);
  const [logsOpen, setLogsOpen] = useState(false);
  const [showFps, setShowFps] = useState(true);
  const [garageOpen, setGarageOpen] = useState(false);
  const [garageTab, setGarageTab] = useState('cars');
  const [promoOpen, setPromoOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [hubExpanded, setHubExpanded] = useState(() => !detectTouchDevice());
  const [isTouch, setIsTouch] = useState(detectTouchDevice);
  const [initError, setInitError] = useState(null);

  useEffect(() => {
    const onResize = () => setIsTouch(detectTouchDevice());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!mountRef.current) return undefined;
    try {
      const engine = new KuchindaGameEngine(
        mountRef.current,
        (snapshot) => setHud(snapshot),
        () => setLogsOpen((prev) => !prev)
      );
      engineRef.current = engine;
      if (radarRef.current) engine.setRadarCanvas(radarRef.current);

      return () => {
        engine.dispose();
        engineRef.current = null;
      };
    } catch (err) {
      gameLogger.logError(err, { source: 'engine_init' });
      setInitError(err instanceof Error ? err.message : String(err));
      return undefined;
    }
  }, []);

  useEffect(() => {
    if (engineRef.current && radarRef.current) {
      engineRef.current.setRadarCanvas(radarRef.current);
    }
  }, [hud.running]);

  // Mount existing createLogBagWidget lazily inside collapsible drawer (collapsed by default)
  useEffect(() => {
    if (!logsOpen || !logSlotRef.current) return undefined;
    const widget = gameLogger.createLogBagWidget(logSlotRef.current, { previewLimit: 40 });
    return () => widget.destroy();
  }, [logsOpen]);

  // Mount nipplejs virtual joystick on mobile/touch screens (zero scroll interference, clean unmount)
  useEffect(() => {
    if (!isTouch || !hud.running || !joystickZoneRef.current) return undefined;
    const manager = nipplejs.create({
      zone: joystickZoneRef.current,
      mode: 'static',
      position: { left: '50%', top: '50%' },
      size: window.innerHeight <= 520 ? 74 : 84,
      color: '#f59e0b',
      restOpacity: 0.72,
    });
    manager.on('move', (_evt, data) => {
      if (!data?.vector) return;
      const steer = Math.max(-1, Math.min(1, -data.vector.x));
      const throttle = Math.max(-1, Math.min(1, data.vector.y));
      engineRef.current?.setTouchInput({ steer, throttle });
    });
    manager.on('end', () => {
      engineRef.current?.setTouchInput({ steer: 0, throttle: 0 });
    });
    return () => manager.destroy();
  }, [isTouch, hud.running]);

  const holdTouch = (partialOn, partialOff) => ({
    onPointerDown: (e) => {
      e.preventDefault();
      engineRef.current?.setTouchInput(partialOn);
    },
    onPointerUp: () => engineRef.current?.setTouchInput(partialOff),
    onPointerCancel: () => engineRef.current?.setTouchInput(partialOff),
    onPointerLeave: () => engineRef.current?.setTouchInput(partialOff),
  });

  const energyColor = hud.energy > 45 ? '#22c55e' : hud.energy > 20 ? '#f59e0b' : '#ef4444';

  return (
    <div className={`game-shell ${hud.turboSec > 0 ? 'turbo-active' : ''}`}>
      <div className="canvas-mount" ref={mountRef} />

      {initError && (
        <div className="title-overlay">
          <div className="title-card" style={{ borderColor: '#ef4444' }}>
            <span className="title-badge" style={{ color: '#fecaca', borderColor: '#ef4444' }}>
              WebGL / Startup Error
            </span>
            <h1 style={{ fontSize: 26 }}>Unable to Load Kuchinda</h1>
            <p className="title-desc" style={{ color: '#fecaca', fontFamily: 'ui-monospace, monospace', fontSize: 12 }}>
              {initError}
            </p>
            <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
              Reload Game
            </button>
          </div>
        </div>
      )}

      {!initError && !hud.running && (
        <div className="title-overlay">
          <div className="title-card">
            <span className="title-badge">Shri Annapurna Edition • Kuchinda, Sambalpur, Odisha 768222</span>
            <h1>GTA: Kuchinda</h1>
            <p className="title-sub">Shri Annapurna Sweets &amp; Snacks</p>
            <p className="title-desc">
              Home of famous <strong>Rosi Gola</strong>, <strong>Kaju Katli</strong>,{' '}
              <strong>Chena Podi</strong>, <strong>Biri Bara</strong> &amp; <strong>Idli</strong>.
              Drive <strong>16 PBR vehicles</strong> across real Kuchinda with live AI traffic,
              pedestrians, sirens &amp; Web Audio SFX.
            </p>
            <div className="title-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => engineRef.current?.start('freeroam')}
              >
                ▶ Play &amp; Drive Fleet
              </button>
            </div>
            <div className="controls-legend">
              <kbd>WASD</kbd> / <kbd>Arrows</kbd> Drive · <kbd>Space</kbd> Brake · <kbd>Shift</kbd>{' '}
              Boost · <kbd>G</kbd> Siren · <kbd>H</kbd> Horn · <kbd>V</kbd> Camera · <kbd>R</kbd>{' '}
              Hub · <kbd>L</kbd> Logs
            </div>
          </div>
        </div>
      )}

      {hud.running && (
        <div className="hud">
          {/* Top Left: Cash / Score / Streak / Energy / Boost / Wanted */}
          <div className="top-left">
            <div className="stats-row">
              <div className="stat-pill stat-cash">₹{hud.cash}</div>
              <div className="stat-pill stat-score">★ {hud.score} pts</div>
              {showFps && (
                <button
                  type="button"
                  className="stat-pill"
                  style={{ cursor: 'pointer', color: hud.fps >= 50 ? '#4ade80' : '#fbbf24', border: '1px solid rgba(255,255,255,0.16)' }}
                  onClick={() => setShowFps(false)}
                  title="Click to hide FPS badge (re-enable inside Logs)"
                >
                  {hud.fps} FPS
                </button>
              )}
              {hud.streak > 0 && <div className="stat-pill stat-streak">🔥 x{hud.streak}</div>}
              {hud.turboSec > 0 && <div className="stat-pill stat-turbo">☕ TURBO {hud.turboSec}s</div>}
            </div>

            <div className="hud-panel bars-box">
              <div className="bar-line">
                <span className="bar-label">Energy</span>
                <div className="bar-track">
                  <div
                    className="bar-fill"
                    style={{ width: `${hud.energy}%`, background: energyColor }}
                  />
                </div>
                <span>{hud.energy}%</span>
              </div>
              <div className="bar-line">
                <span className="bar-label">Boost</span>
                <div className="bar-track">
                  <div
                    className="bar-fill"
                    style={{ width: `${hud.boost}%`, background: '#38bdf8' }}
                  />
                </div>
                <span>{hud.boost}%</span>
              </div>
            </div>

            {hud.wantedLevel > 0 && (
              <div className="hud-panel wanted-box">
                <span>
                  {[1, 2, 3].map((n) => (
                    <span key={n} className={n <= hud.wantedLevel ? 'star-on' : 'star-off'}>
                      ★
                    </span>
                  ))}
                </span>
                <span style={{ fontSize: 11, color: '#fecaca' }}>
                  {hud.wantedClearSec > 0 ? `Evade ${hud.wantedClearSec}s` : 'WANTED'}
                </span>
              </div>
            )}
          </div>

          {/* Top Right: Compact Mobile Bar (Zero Overlap!) or Full Desktop Bar */}
          <div className="top-right">
            {isTouch ? (
              <div className="mini-toolbar interactive">
                <button
                  type="button"
                  className={`chip-btn ${hud.mode === 'delivery' ? 'active' : ''}`}
                  onClick={() => engineRef.current?.toggleViewMode()}
                >
                  {hud.mode === 'delivery' ? 'CAM' : 'MAP'}
                </button>
                <button
                  type="button"
                  className={`chip-btn ${!hud.soundMuted ? 'active' : ''}`}
                  onClick={() => engineRef.current?.toggleMute()}
                >
                  {hud.soundMuted ? '🔇' : '🔊'}
                </button>
                <button
                  type="button"
                  className={`chip-btn ${garageOpen ? 'active' : ''}`}
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setGarageOpen((prev) => !prev);
                  }}
                >
                  🚗 16
                </button>
                {hud.isEmergency && (
                  <button
                    type="button"
                    className={`chip-btn ${hud.sirenOn ? 'siren-active' : ''}`}
                    onClick={() => engineRef.current?.toggleSiren()}
                  >
                    🚨
                  </button>
                )}
                <button
                  type="button"
                  className={`chip-btn ${mobileMenuOpen ? 'active' : ''}`}
                  onClick={() => setMobileMenuOpen((p) => !p)}
                >
                  {mobileMenuOpen ? '✕' : '☰ More'}
                </button>
              </div>
            ) : (
              <div className="mini-toolbar">
                <button
                  type="button"
                  className={`chip-btn ${hud.mode === 'delivery' ? 'active' : ''}`}
                  onClick={() => engineRef.current?.toggleViewMode()}
                >
                  {hud.mode === 'delivery' ? 'Street View' : 'Aerial View'}
                </button>
                <button
                  type="button"
                  className={`chip-btn ${!hud.soundMuted ? 'active' : ''}`}
                  onClick={() => engineRef.current?.toggleMute()}
                  title="Mute / Unmute All Game Audio"
                >
                  {hud.soundMuted ? '🔇 Muted' : '🔊 Sound'}
                </button>
                <button
                  type="button"
                  className="chip-btn"
                  onClick={() => engineRef.current?.toggleRadio()}
                >
                  ♪ {hud.radioMode.toUpperCase()}
                </button>
                <button
                  type="button"
                  className="chip-btn"
                  onClick={() => engineRef.current?.cycleQuality()}
                  title="Switch Graphics Quality (60 FPS / PC High / Mobile)"
                >
                  ⚙ {hud.quality}
                </button>
                <button
                  type="button"
                  className={`chip-btn ${hud.timeOfDay === 'night' ? 'active' : ''}`}
                  onClick={() => engineRef.current?.toggleDayNight()}
                >
                  {hud.timeOfDay === 'night' ? '🌙 Night' : '☀ Day'}
                </button>
                <button
                  type="button"
                  className={`chip-btn ${garageOpen ? 'active' : ''}`}
                  onClick={() => setGarageOpen((prev) => !prev)}
                >
                  🚗 Garage (16)
                </button>
                {hud.isEmergency && (
                  <button
                    type="button"
                    className={`chip-btn ${hud.sirenOn ? 'siren-active' : ''}`}
                    onClick={() => engineRef.current?.toggleSiren()}
                  >
                    🚨 {hud.sirenOn ? 'Siren ON' : 'Siren (G)'}
                  </button>
                )}
                <button
                  type="button"
                  className={`chip-btn ${logsOpen ? 'active' : ''}`}
                  onClick={() => setLogsOpen((prev) => !prev)}
                >
                  Logs (L)
                </button>
              </div>
            )}

            {isTouch && mobileMenuOpen && (
              <div className="mobile-menu-panel interactive">
                <button type="button" className="chip-btn" onClick={() => engineRef.current?.cycleQuality()}>
                  ⚙ {hud.quality}
                </button>
                <button type="button" className="chip-btn" onClick={() => engineRef.current?.toggleDayNight()}>
                  {hud.timeOfDay === 'night' ? '🌙 Night' : '☀ Day'}
                </button>
                <button type="button" className="chip-btn" onClick={() => engineRef.current?.toggleRadio()}>
                  ♪ {hud.radioMode.toUpperCase()}
                </button>
                <button
                  type="button"
                  className="chip-btn"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setLogsOpen((p) => !p);
                  }}
                >
                  Logs
                </button>
              </div>
            )}

            {garageOpen && (
              <div className="hud-panel garage-drawer interactive">
                <div className="garage-head">
                  <span>GARAGE • 16 PBR VEHICLES</span>
                  <button type="button" className="garage-close" onClick={() => setGarageOpen(false)}>
                    ✕
                  </button>
                </div>
                <div className="garage-tabs">
                  {GARAGE_CATEGORIES.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      className={`garage-tab ${garageTab === cat.id ? 'active' : ''}`}
                      onClick={() => setGarageTab(cat.id)}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
                <div className="garage-list">
                  {(GARAGE_CATEGORIES.find((c) => c.id === garageTab)?.ids || []).map((vid) => {
                    const spec = VEHICLE_PROFILES[vid];
                    if (!spec) return null;
                    const active = hud.vehicleId === vid;
                    return (
                      <button
                        key={vid}
                        type="button"
                        className={`garage-item ${active ? 'active' : ''}`}
                        onClick={() => engineRef.current?.spawnVehicle(vid, true)}
                      >
                        <span
                          className="garage-swatch"
                          style={{ background: `#${spec.color.toString(16).padStart(6, '0')}` }}
                        />
                        <span className="garage-info">
                          <strong>{spec.name}</strong>
                          <small>
                            {spec.physics.maxSpeedKmh} km/h · {spec.physics.mass} kg
                            {spec.isEmergency ? ' · 🚨 Siren' : ''}
                          </small>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {hud.order ? (
              <div className="hud-panel order-card">
                <div className="order-head">
                  <span style={{ color: hud.order.phase === 'pickup' ? '#fbbf24' : '#4ade80' }}>
                    {hud.order.phase === 'pickup' ? 'STEP 1/2: PICKUP' : 'STEP 2/2: DROP-OFF'}
                  </span>
                  <span className={`order-timer ${hud.order.phase === 'dropoff' && hud.order.timeLeft < 15 ? 'low' : ''}`}>
                    {hud.order.phase === 'pickup' ? `₹${hud.order.payout}+tip` : `${hud.order.timeLeft}s`}
                  </span>
                </div>
                <div className="order-dest">
                  {hud.order.phase === 'pickup' ? 'Shri Annapurna Sweets & Snacks' : hud.order.destinationName}
                </div>
                <div className="order-meta">
                  {hud.order.phase === 'pickup' ? (
                    <>
                      Collect hot order → <strong>{hud.order.destinationName}</strong>
                      <br />
                      Customer: <strong>{hud.order.customerName}</strong> ({hud.order.items.join(', ')})
                    </>
                  ) : (
                    <>
                      Customer: <strong>{hud.order.customerName}</strong>
                      <br />
                      Items: {hud.order.items.join(', ')} • ₹{hud.order.payout}+tip
                    </>
                  )}
                </div>
                <button
                  type="button"
                  className="order-action-btn"
                  onClick={() => engineRef.current?.startDeliveryOrder()}
                >
                  ↻ New Order
                </button>
              </div>
            ) : isTouch && !hubExpanded ? (
              <div className="mobile-compact-hub interactive">
                <button
                  type="button"
                  className="chip-btn active"
                  style={{ background: '#16a34a', color: '#fff', borderColor: '#4ade80' }}
                  onClick={() => engineRef.current?.startDeliveryOrder()}
                >
                  🚚 Deliver
                </button>
                {hud.nearHub && (
                  <button
                    type="button"
                    className="chip-btn"
                    style={{ background: '#b45309', color: '#fef3c7', borderColor: '#fbbf24' }}
                    onClick={() => engineRef.current?.eatAtHub()}
                  >
                    🍽 Eat
                  </button>
                )}
                <button
                  type="button"
                  className="chip-btn"
                  onClick={() => setHubExpanded(true)}
                >
                  Hub ▾
                </button>
              </div>
            ) : (
              <div className="hud-panel order-card interactive">
                <div className="order-head">
                  <span>Shri Annapurna Hub</span>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <button
                      type="button"
                      className="garage-close"
                      style={{ fontSize: 10, color: '#fbbf24', fontWeight: 700 }}
                      onClick={() => setPromoOpen((p) => !p)}
                    >
                      {promoOpen ? 'Hide' : isTouch ? '🍬' : '🍬 Specials'}
                    </button>
                    {isTouch && (
                      <button
                        type="button"
                        className="garage-close"
                        style={{ fontSize: 12, color: '#e2e8f0' }}
                        onClick={() => setHubExpanded(false)}
                      >
                        ▴
                      </button>
                    )}
                  </div>
                </div>
                <div className="order-meta" style={{ marginTop: 4, lineHeight: 1.5 }}>
                  <strong>Rosi Gola · Kaju Katli · Chena Podi</strong>
                  <br />
                  Biri Bara · Idli • PIN <strong>768222</strong>
                  <br />
                  <strong>Traffic:</strong> {hud.aiTrafficCount || 100}+ AI · <strong>NPCs:</strong> {hud.pedCount || 160}
                </div>
                <button
                  type="button"
                  className="order-action-btn primary"
                  onClick={() => engineRef.current?.startDeliveryOrder()}
                >
                  🚚 Start Delivery
                </button>
                {hud.nearHub && (
                  <button
                    type="button"
                    className="order-action-btn"
                    onClick={() => engineRef.current?.eatAtHub()}
                  >
                    🍽 Eat &amp; Refill (E)
                  </button>
                )}
                {promoOpen && (
                  <div className="promo-grid">
                    {SIGNATURE_SWEETS.map((it) => (
                      <button
                        key={it.id}
                        type="button"
                        className="promo-chip"
                        onClick={() => engineRef.current?.buyFood(it)}
                      >
                        {it.emoji} {it.name} · ₹{it.price}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Collapsible Local Log Bag Widget */}
          {logsOpen && (
            <div className="log-drawer interactive">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, padding: '4px 8px', borderRadius: 8, background: 'rgba(15,23,42,0.85)', border: '1px solid rgba(255,255,255,0.14)', fontSize: 11, color: '#e2e8f0' }}>
                <span>Live FPS: <strong style={{ color: hud.fps >= 50 ? '#4ade80' : '#fbbf24' }}>{hud.fps}</strong> · Preset: <strong>{hud.quality}</strong></span>
                <button type="button" className="chip-btn" style={{ padding: '2px 8px', fontSize: 10 }} onClick={() => setShowFps((p) => !p)}>
                  {showFps ? 'Hide FPS' : 'Show FPS'}
                </button>
              </div>
              <div ref={logSlotRef} />
            </div>
          )}

          {/* Toast */}
          {hud.toast && <div className={`toast ${hud.toast.tone}`}>{hud.toast.text}</div>}

          {/* Floating Vehicle Enter / Exit Prompt (works on PC & Mobile!) */}
          {hud.nearbyVehicleName && !hud.inVehicle && (
            <button
              type="button"
              className="enter-prompt interactive"
              onClick={() => engineRef.current?.triggerAction('enterExit')}
            >
              Press <kbd>F</kbd> (or Tap) to Enter <strong>{hud.nearbyVehicleName}</strong>
            </button>
          )}

          {hud.isFallen && (
            <button
              type="button"
              className="enter-prompt interactive"
              style={{
                bottom: hud.nearHub && hud.energy < 98 ? 152 : isTouch ? 152 : 76,
                background: 'linear-gradient(135deg, #ea580c, #dc2626)',
                borderColor: '#fde047',
                fontSize: 15,
                padding: '12px 22px',
              }}
              onClick={() => engineRef.current?.pickUpBike()}
            >
              🏍 Pick Up Bike (<kbd>F</kbd> / <kbd>E</kbd>)
            </button>
          )}

          {hud.inVehicle && !hud.isFallen && !isTouch && !(hud.nearHub && hud.energy < 98) && (
            <button
              type="button"
              className="enter-prompt exit interactive"
              onClick={() => engineRef.current?.triggerAction('enterExit')}
            >
              Driving <strong>{hud.vehicleName}</strong>
              {hud.isEmergency ? (
                <>
                  {' '}· <kbd>G</kbd> Siren
                </>
              ) : null}{' '}
              · <kbd>H</kbd> Horn · <kbd>V</kbd> Camera
            </button>
          )}

          {/* Caught / Low-Energy / Delivery Complete Banner */}
          {hud.banner && (
            <div className={`event-banner ${hud.banner.kind}`}>
              <h2>{hud.banner.title}</h2>
              <p>{hud.banner.subtitle}</p>
            </div>
          )}

          {/* Exclusive Shri Annapurna Food Refill Menu */}
          {hud.nearHub && hud.energy < 98 && (
            <div className="hud-panel food-card interactive">
              <div className="food-title">
                <span>Shri Annapurna Sweets &amp; Snacks — Energy Refill</span>
                <span style={{ color: '#4ade80' }}>₹{hud.cash}</span>
              </div>
              <div className="food-grid">
                {FOOD_MENU.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="food-btn"
                    onClick={() => engineRef.current?.buyFood(item.id)}
                  >
                    <span>
                      {item.emoji} {item.name}
                    </span>
                    <span className="food-price">
                      ₹{item.price} (+{item.energy}%)
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Bottom Left: Mini-Map Radar + Distance + Vehicle Chip */}
          <div className="bottom-left">
            <div className="radar-wrap">
              <canvas ref={radarRef} className="radar-canvas" width={140} height={140} />
              <div className="target-readout">
                <strong>{hud.target.distanceText}</strong> → {hud.target.name}
              </div>
            </div>

            <div className="hud-panel vehicle-chip">
              <div className="speed-num">{hud.speedKmh} km/h</div>
              <div style={{ color: '#d6d3d1', fontSize: 11 }}>{hud.vehicleName}</div>
              <div style={{ color: '#a8a29e', fontSize: 10, marginTop: 2 }}>
                F: Vehicle · H: Horn · R: Respawn
              </div>
            </div>
          </div>

          {/* Auto-detected Mobile / iPhone Touch Controls powered by nipplejs */}
          {isTouch && (
            <div className="touch-controls">
              <div className="nipple-zone" ref={joystickZoneRef} />
              <div className="touch-col">
                <div className="touch-group">
                  <button
                    type="button"
                    className="touch-btn sm"
                    onClick={() => setGarageOpen((p) => !p)}
                  >
                    GAR
                  </button>
                  <button
                    type="button"
                    className="touch-btn sm"
                    onClick={() => engineRef.current?.toggleViewMode()}
                  >
                    CAM
                  </button>
                  <button
                    type="button"
                    className="touch-btn sm"
                    onClick={() => engineRef.current?.triggerAction('horn')}
                  >
                    H
                  </button>
                  {hud.isEmergency && (
                    <button
                      type="button"
                      className="touch-btn sm"
                      style={{ background: hud.sirenOn ? '#dc2626' : undefined }}
                      onClick={() => engineRef.current?.toggleSiren()}
                    >
                      🚨
                    </button>
                  )}
                </div>
                <div className="touch-group">
                  <button
                    type="button"
                    className="touch-btn brake"
                    {...holdTouch({ brake: true, throttle: -0.75 }, { brake: false, throttle: 0 })}
                  >
                    BRK
                  </button>
                  <button
                    type="button"
                    className="touch-btn boost"
                    {...holdTouch({ boost: true, throttle: 1 }, { boost: false, throttle: 0 })}
                  >
                    ⚡
                  </button>
                  <button
                    type="button"
                    className="touch-btn gas"
                    {...holdTouch({ throttle: 1 }, { throttle: 0 })}
                  >
                    ▲
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <GameErrorBoundary>
      <GameApp />
    </GameErrorBoundary>
  );
}
