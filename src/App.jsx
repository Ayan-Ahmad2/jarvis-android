import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  import { SpeechRecognition } from '@capacitor-community/speech-recognition';
  Mic, MicOff, Send, Volume2, VolumeX, Plus, Trash2, Edit3, Check, X,
  Settings, Globe, MessageSquare, Shield, Cpu, Activity, Clock, Wifi,
  Copy, ChevronLeft, ChevronRight, Sparkles, Sliders, User, AlertCircle,
  Search, ExternalLink, RefreshCw, Terminal, Zap, Radio, Download
} from 'lucide-react';

// ============================================================================
// JARVIS CONFIGURATION & CONSTANTS
// ============================================================================
const STORAGE_KEYS = {
  SESSIONS: 'jarvis_sessions_v1',
  SETTINGS: 'jarvis_settings_v1',
  MEMORY: 'jarvis_memory_v1',
};

// Automatically resolves unified same-origin API in production or localhost:3001 in Vite dev
const getDefaultBackendUrl = () => {
  try {
    // Safe check for optional build-time env variables without using import.meta syntax
    const globalEnv =
      typeof window !== 'undefined' && window.__JARVIS_BACKEND_URL__
        ? String(window.__JARVIS_BACKEND_URL__).trim()
        : '';
    if (globalEnv) return globalEnv.replace(/\/$/, '');

    if (typeof window === 'undefined') return 'http://localhost:3001';
    const { protocol, hostname, port } = window.location;
    // Local Vite dev server -> local Express server
    if (port === '5173') return `${protocol}//${hostname}:3001`;
    // Capacitor Android APK WebView or sandboxed preview -> no local Node server on device
    if (!hostname || hostname === 'localhost' || protocol === 'file:' || protocol === 'about:') {
      return '';
    }
    return window.location.origin;
  } catch {
    return '';
  }
};

// Safe localStorage helpers for Android WebViews / private tabs
const safeStorageGet = (key) => {
  try {
    return typeof window !== 'undefined' && window.localStorage
      ? window.localStorage.getItem(key)
      : null;
  } catch {
    return null;
  }
};

const safeStorageSet = (key, value) => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
    }
  } catch {}
};

// Error Boundary so any unexpected runtime issue displays a diagnostic HUD instead of a blank screen
class JarvisErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, errorMessage: error?.message || 'Unknown rendering exception' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#020611] text-cyan-200 flex flex-col items-center justify-center p-6 font-mono text-center">
          <div className="max-w-md w-full p-5 rounded-2xl bg-slate-950 border border-rose-500/40 space-y-3">
            <div className="text-xs tracking-widest uppercase text-rose-400">
              JARVIS HUD RECOVERY PROTOCOL
            </div>
            <p className="text-xs text-slate-300 break-words">{this.state.errorMessage}</p>
            <button
              type="button"
              onClick={() => {
                try {
                  window.localStorage.removeItem(STORAGE_KEYS.SESSIONS);
                  window.localStorage.removeItem(STORAGE_KEYS.SETTINGS);
                } catch {}
                this.setState({ hasError: false, errorMessage: '' });
              }}
              className="px-4 py-2 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-300 text-xs"
            >
              RESET HUD STATE & REBOOT
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const DEFAULT_SETTINGS = {
  userName: 'Sir',
  language: 'en-IN', // 'en-US', 'en-IN', 'hi-IN', 'hinglish'
  responseStyle: 'balanced', // 'concise', 'balanced', 'detailed'
  voiceURI: '',
  voicePitch: 0.92,
  voiceRate: 1.02,
  voiceVolume: 1.0,
  autoSpeak: true,
  webSearchEnabled: true,
  memoryEnabled: true,
  alwaysReadyWakeWord: false, // Android APK Always-On "Hey Jarvis" foreground service toggle
  backendUrl: getDefaultBackendUrl(),
  useDirectDemoFallback: true, // Uses built-in Gemini endpoint if local Groq server isn't running
  hudTheme: 'cyan', // 'cyan', 'cobalt', 'emerald'
};

const THEME_CONFIG = {
  cyan: {
    primary: '#00f0ff',
    secondary: '#0066ff',
    glow: 'rgba(0, 240, 255, 0.45)',
    border: 'rgba(0, 240, 255, 0.25)',
    bgTint: 'rgba(0, 240, 255, 0.06)',
    textAccent: 'text-cyan-400',
    borderAccent: 'border-cyan-500/30',
  },
  cobalt: {
    primary: '#3b82f6',
    secondary: '#6366f1',
    glow: 'rgba(59, 130, 246, 0.45)',
    border: 'rgba(59, 130, 246, 0.28)',
    bgTint: 'rgba(59, 130, 246, 0.08)',
    textAccent: 'text-blue-400',
    borderAccent: 'border-blue-500/30',
  },
  emerald: {
    primary: '#10b981',
    secondary: '#06b6d4',
    glow: 'rgba(16, 185, 129, 0.45)',
    border: 'rgba(16, 185, 129, 0.25)',
    bgTint: 'rgba(16, 185, 129, 0.06)',
    textAccent: 'text-emerald-400',
    borderAccent: 'border-emerald-500/30',
  },
};

// ============================================================================
// UTILITY: LIGHTWEIGHT MARKDOWN RENDERER (No external heavy parser needed)
// ============================================================================
function FormattedMessage({ text, accentClass }) {
  if (!text) return null;

  const lines = text.split('\n');
  const elements = [];
  let inCodeBlock = false;
  let codeLines = [];
  let codeLang = '';

  const formatInline = (line) => {
    // Handle bold **text**, inline code `code`, and links [title](url)
    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g);
    return parts.map((part, idx) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return <strong key={idx} className="font-semibold text-white">{part.slice(2, -2)}</strong>;
      }
      if (part.startsWith('`') && part.endsWith('`')) {
        return (
          <code key={idx} className="px-1.5 py-0.5 mx-0.5 rounded bg-slate-800/90 text-cyan-300 font-mono text-xs border border-cyan-500/20">
            {part.slice(1, -1)}
          </code>
        );
      }
      const linkMatch = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (linkMatch) {
        return (
          <a
            key={idx}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="text-cyan-400 underline hover:text-cyan-300 inline-flex items-center gap-0.5"
          >
            {linkMatch[1]}
            <ExternalLink className="w-3 h-3 inline" />
          </a>
        );
      }
      return part;
    });
  };

  lines.forEach((line, index) => {
    if (line.trim().startsWith('```')) {
      if (!inCodeBlock) {
        inCodeBlock = true;
        codeLang = line.trim().slice(3).trim();
        codeLines = [];
      } else {
        inCodeBlock = false;
        elements.push(
          <div key={`code-${index}`} className="my-2.5 rounded-lg overflow-hidden border border-cyan-500/25 bg-slate-950/90">
            <div className="px-3 py-1 bg-slate-900/90 border-b border-cyan-500/15 flex justify-between items-center text-[10px] uppercase tracking-wider text-slate-400 font-mono">
              <span>{codeLang || 'CODE'}</span>
            </div>
            <pre className="p-3 text-xs font-mono text-cyan-100 overflow-x-auto leading-relaxed">
              <code>{codeLines.join('\n')}</code>
            </pre>
          </div>
        );
      }
      return;
    }

    if (inCodeBlock) {
      codeLines.push(line);
      return;
    }

    if (line.startsWith('### ')) {
      elements.push(<h4 key={index} className={`text-sm font-bold mt-3 mb-1 tracking-wide ${accentClass}`}>{formatInline(line.slice(4))}</h4>);
    } else if (line.startsWith('## ')) {
      elements.push(<h3 key={index} className={`text-base font-bold mt-3 mb-1 tracking-wide ${accentClass}`}>{formatInline(line.slice(3))}</h3>);
    } else if (line.trim().startsWith('- ') || line.trim().startsWith('* ')) {
      elements.push(
        <div key={index} className="flex items-start gap-2 my-1 pl-1">
          <span className="text-cyan-400 mt-1.5 w-1.5 h-1.5 rounded-full bg-cyan-400 shrink-0" />
          <span className="text-slate-200 leading-relaxed">{formatInline(line.trim().slice(2))}</span>
        </div>
      );
    } else if (/^\d+\.\s/.test(line.trim())) {
      const num = line.trim().match(/^(\d+\.)\s(.*)/);
      elements.push(
        <div key={index} className="flex items-start gap-2 my-1 pl-1">
          <span className="text-cyan-400 font-mono text-xs mt-0.5 shrink-0">{num[1]}</span>
          <span className="text-slate-200 leading-relaxed">{formatInline(num[2])}</span>
        </div>
      );
    } else if (line.trim() === '') {
      elements.push(<div key={index} className="h-2" />);
    } else {
      elements.push(<p key={index} className="text-slate-200 leading-relaxed my-0.5">{formatInline(line)}</p>);
    }
  });

  return <div className="text-sm break-words">{elements}</div>;
}

// ============================================================================
// COMPONENT: JARVIS CIRCULAR AI CORE (Hardware-accelerated, low-RAM friendly)
// ============================================================================
function JarvisCore({ status, audioLevel, theme, onClick }) {
  // status: 'idle' | 'listening' | 'thinking' | 'speaking'
  const colors = THEME_CONFIG[theme] || THEME_CONFIG.cyan;

  const stateConfig = {
    idle: {
      label: 'STANDBY // READY',
      ringSpeed1: '18s',
      ringSpeed2: '26s',
      scale: 1,
      pulseOpacity: 0.45,
      coreColor: colors.primary,
    },
    listening: {
      label: 'AUDIO INPUT ACTIVE',
      ringSpeed1: '5s',
      ringSpeed2: '8s',
      scale: 1.06 + audioLevel * 0.14,
      pulseOpacity: 0.85,
      coreColor: '#38bdf8',
    },
    thinking: {
      label: 'NEURAL PROCESSING',
      ringSpeed1: '1.8s',
      ringSpeed2: '2.5s',
      scale: 1.03,
      pulseOpacity: 0.9,
      coreColor: '#818cf8',
    },
    speaking: {
      label: 'VOCAL SYNTHESIS',
      ringSpeed1: '6s',
      ringSpeed2: '10s',
      scale: 1.04 + audioLevel * 0.18,
      pulseOpacity: 0.95,
      coreColor: colors.primary,
    },
  }[status] || {
    label: 'STANDBY // READY',
    ringSpeed1: '18s',
    ringSpeed2: '26s',
    scale: 1,
    pulseOpacity: 0.45,
    coreColor: colors.primary,
  };

  return (
    <div className="flex flex-col items-center justify-center select-none my-2 sm:my-3">
      <button
        type="button"
        onClick={onClick}
        aria-label="JARVIS Core Interaction"
        className="relative w-44 h-44 sm:w-56 sm:h-56 flex items-center justify-center rounded-full focus:outline-none group cursor-pointer"
        style={{ WebkitTapHighlightColor: 'transparent' }}
      >
        {/* Ambient Radial Aura */}
        <div
          className="absolute inset-0 rounded-full transition-all duration-300 pointer-events-none"
          style={{
            background: `radial-gradient(circle, ${colors.glow} 0%, rgba(2, 6, 23, 0) 70%)`,
            opacity: stateConfig.pulseOpacity,
            transform: `scale(${stateConfig.scale * 1.15})`,
          }}
        />

        {/* SVG Precision HUD Rings */}
        <svg
          viewBox="0 0 240 240"
          className="w-full h-full overflow-visible drop-shadow-[0_0_12px_rgba(0,240,255,0.35)]"
        >
          <defs>
            <radialGradient id="coreGrad" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
              <stop offset="35%" stopColor={stateConfig.coreColor} stopOpacity="0.85" />
              <stop offset="75%" stopColor={colors.secondary} stopOpacity="0.35" />
              <stop offset="100%" stopColor="#020617" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Outer Static Calibration Ring */}
          <circle
            cx="120"
            cy="120"
            r="112"
            fill="none"
            stroke={colors.primary}
            strokeOpacity="0.18"
            strokeWidth="1"
          />

          {/* Outer Segmented Rotating Ring */}
          <g
            style={{
              transformOrigin: '120px 120px',
              animation: `spinClockwise ${stateConfig.ringSpeed1} linear infinite`,
            }}
          >
            <circle
              cx="120"
              cy="120"
              r="102"
              fill="none"
              stroke={colors.primary}
              strokeOpacity="0.55"
              strokeWidth="2.5"
              strokeDasharray="42 18 12 18 65 25"
              strokeLinecap="round"
            />
            <circle
              cx="120"
              cy="120"
              r="95"
              fill="none"
              stroke={colors.secondary}
              strokeOpacity="0.4"
              strokeWidth="1"
              strokeDasharray="4 8"
            />
          </g>

          {/* Counter-Rotating Tactical Ring */}
          <g
            style={{
              transformOrigin: '120px 120px',
              animation: `spinCounterClockwise ${stateConfig.ringSpeed2} linear infinite`,
            }}
          >
            <circle
              cx="120"
              cy="120"
              r="82"
              fill="none"
              stroke={stateConfig.coreColor}
              strokeOpacity="0.75"
              strokeWidth="3"
              strokeDasharray="28 22 6 22"
            />
            {/* Cardinal Tick Nodes */}
            <circle cx="120" cy="38" r="2.5" fill={colors.primary} />
            <circle cx="120" cy="202" r="2.5" fill={colors.primary} />
            <circle cx="38" cy="120" r="2.5" fill={colors.primary} />
            <circle cx="202" cy="120" r="2.5" fill={colors.primary} />
          </g>

          {/* Inner Harmonic Ring */}
          <circle
            cx="120"
            cy="120"
            r={62 + audioLevel * 10}
            fill="none"
            stroke={colors.primary}
            strokeOpacity={status === 'idle' ? '0.35' : '0.85'}
            strokeWidth={status === 'thinking' ? '3' : '1.5'}
            strokeDasharray={status === 'thinking' ? '14 10' : 'none'}
            className="transition-all duration-150"
          />

          {/* Central Neural Nucleus */}
          <circle
            cx="120"
            cy="120"
            r={38 + audioLevel * 14}
            fill="url(#coreGrad)"
            className="transition-all duration-100"
          />

          {/* Center Geometric Aperture */}
          <circle
            cx="120"
            cy="120"
            r="22"
            fill="#030917"
            stroke={colors.primary}
            strokeWidth="1.5"
            strokeOpacity="0.8"
          />
          <circle
            cx="120"
            cy="120"
            r={status === 'listening' ? '9' : status === 'speaking' ? '7' : '4'}
            fill={stateConfig.coreColor}
            className="transition-all duration-200"
          />
        </svg>

        {/* Subtle Tap Hint */}
        <span className="absolute -bottom-1 text-[10px] font-mono tracking-[0.2em] uppercase text-slate-400 group-hover:text-cyan-300 transition-colors">
          {status === 'listening' ? 'TAP TO SEND' : status === 'speaking' ? 'TAP TO INTERRUPT' : 'TAP TO SPEAK'}
        </span>
      </button>

      {/* Core Telemetry Status Pill */}
      <div
        className="mt-3 px-3.5 py-1 rounded-full border backdrop-blur-md flex items-center gap-2 text-[11px] font-mono tracking-widest uppercase"
        style={{
          borderColor: colors.border,
          backgroundColor: colors.bgTint,
          color: colors.primary,
        }}
      >
        <span
          className={`w-2 h-2 rounded-full ${
            status === 'idle' ? 'bg-cyan-400 animate-pulse' :
            status === 'listening' ? 'bg-sky-400 animate-ping' :
            status === 'thinking' ? 'bg-indigo-400 animate-bounce' :
            'bg-emerald-400 animate-pulse'
          }`}
        />
        <span>{stateConfig.label}</span>
      </div>
    </div>
  );
}

// ============================================================================
// COMPONENT: AUDIO WAVEFORM VISUALIZER
// ============================================================================
function AudioWaveform({ active, level, mode, theme }) {
  const colors = THEME_CONFIG[theme] || THEME_CONFIG.cyan;
  const bars = 18;

  if (!active) return null;

  return (
    <div className="flex items-center justify-center gap-1 h-7 px-3 py-1 rounded-full bg-slate-900/80 border border-cyan-500/25">
      <span className="text-[10px] font-mono uppercase tracking-wider mr-1.5" style={{ color: colors.primary }}>
        {mode === 'listening' ? 'MIC' : 'VOICE'}
      </span>
      {Array.from({ length: bars }).map((_, idx) => {
        const centerDist = Math.abs(idx - bars / 2) / (bars / 2);
        const waveFactor = Math.max(0.2, 1 - centerDist * 0.7);
        const dynamicHeight = Math.max(
          4,
          Math.min(22, 4 + level * 22 * waveFactor * (0.6 + ((idx * 7) % 5) * 0.12))
        );
        return (
          <span
            key={idx}
            className="w-1 rounded-full transition-all duration-75"
            style={{
              height: `${dynamicHeight}px`,
              backgroundColor: colors.primary,
              opacity: 0.55 + waveFactor * 0.45,
            }}
          />
        );
      })}
    </div>
  );
}

// ============================================================================
// MAIN APPLICATION: JARVIS PERSONAL AI ASSISTANT
// ============================================================================
function JarvisAssistantContent() {
  // --- Persistent State ---
  const [settings, setSettings] = useState(() => {
    try {
      const saved = safeStorageGet(STORAGE_KEYS.SETTINGS);
      return saved ? { ...DEFAULT_SETTINGS, ...JSON.parse(saved) } : DEFAULT_SETTINGS;
    } catch {
      return DEFAULT_SETTINGS;
    }
  });

  const [sessions, setSessions] = useState(() => {
    try {
      const saved = safeStorageGet(STORAGE_KEYS.SESSIONS);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0 && Array.isArray(parsed[0]?.messages)) {
          return parsed;
        }
      }
    } catch {}
    return [
      {
        id: 'session-' + Date.now(),
        title: 'Primary Neural Link',
        updatedAt: Date.now(),
        messages: [
          {
            id: 'welcome-1',
            role: 'assistant',
            content:
              'Good day. **JARVIS** online and operational. All primary systems are nominal. How may I assist you today?',
            timestamp: Date.now(),
            sources: [],
          },
        ],
      },
    ];
  });

  const [memoryFacts, setMemoryFacts] = useState(() => {
    try {
      const saved = safeStorageGet(STORAGE_KEYS.MEMORY);
      const parsed = saved ? JSON.parse(saved) : null;
      return Array.isArray(parsed) ? parsed : ['User prefers clear, well-structured assistance.'];
    } catch {
      return [];
    }
  });

  // --- UI & Navigation State ---
  const [activeSessionId, setActiveSessionId] = useState(() => sessions[0]?.id || '');
  const [activeView, setActiveView] = useState('assistant'); // 'assistant' | 'settings'
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [editingSessionId, setEditingSessionId] = useState(null);
  const [editingTitle, setEditingTitle] = useState('');

  // --- Input & Processing State ---
  const [inputText, setInputText] = useState('');
  const [coreStatus, setCoreStatus] = useState('idle'); // 'idle' | 'listening' | 'thinking' | 'speaking'
  const [errorBanner, setErrorBanner] = useState('');
  const [isSearchingWeb, setIsSearchingWeb] = useState(false);
  const [backendStatus, setBackendStatus] = useState('checking'); // 'online' | 'fallback' | 'checking'
  const [serverCapabilities, setServerCapabilities] = useState({ groqConfigured: false, searchConfigured: false });
  const [copiedId, setCopiedId] = useState(null);
  const [newMemoryInput, setNewMemoryInput] = useState('');

  // --- Voice & Audio State ---
  const [availableVoices, setAvailableVoices] = useState([]);
  const [micPermission, setMicPermission] = useState('prompt'); // 'granted' | 'denied' | 'prompt' | 'unsupported'
  const [audioLevel, setAudioLevel] = useState(0);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [isAndroidApk, setIsAndroidApk] = useState(false);
  const [nativeStatus, setNativeStatus] = useState({
    serviceRunning: false,
    micGranted: false,
    notifGranted: false,
    batteryUnrestricted: false,
    offlineEngineReady: false,
  });

  // --- HUD Telemetry Clock ---
  const [clockStr, setClockStr] = useState('');

  // --- Refs ---
  const recognitionRef = useRef(null);
  const audioContextRef = useRef(null);
  const analyserRef = useRef(null);
  const micStreamRef = useRef(null);
  const animFrameRef = useRef(null);
  const abortControllerRef = useRef(null);
  const chatEndRef = useRef(null);
  const speakingIntervalRef = useRef(null);

  const theme = THEME_CONFIG[settings.hudTheme] || THEME_CONFIG.cyan;

  const activeSession = useMemo(() => {
    const found = sessions.find((s) => s.id === activeSessionId) || sessions[0];
    if (!found) {
      return { id: 'fallback', title: 'Primary Neural Link', messages: [] };
    }
    return {
      ...found,
      messages: Array.isArray(found.messages) ? found.messages : [],
    };
  }, [sessions, activeSessionId]);

  // --- Sync to LocalStorage ---
  useEffect(() => {
    safeStorageSet(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
  }, [settings]);

  useEffect(() => {
    safeStorageSet(STORAGE_KEYS.SESSIONS, JSON.stringify(sessions));
  }, [sessions]);

  useEffect(() => {
    safeStorageSet(STORAGE_KEYS.MEMORY, JSON.stringify(memoryFacts));
  }, [memoryFacts]);

  // --- HUD Live Clock ---
  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setClockStr(
        now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
    };
    updateClock();
    const timer = setInterval(updateClock, 1000);
    return () => clearInterval(timer);
  }, []);

  // --- Auto-scroll chat ---
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeSession?.messages?.length, coreStatus]);

  // --- Check Backend Health (Groq Express Server) ---
  const checkBackendHealth = useCallback(async () => {
    const baseUrl = (settings.backendUrl || getDefaultBackendUrl()).replace(/\/$/, '');
    if (!baseUrl) {
      setBackendStatus('fallback');
      return;
    }

    setBackendStatus('checking');
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`${baseUrl}/api/health`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (res.ok) {
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          setBackendStatus('fallback');
          return;
        }
        const healthData = await res.json();
        setServerCapabilities({
          groqConfigured: Boolean(healthData.groqConfigured),
          searchConfigured: Boolean(healthData.searchConfigured),
        });
        setBackendStatus('online');
      } else {
        setBackendStatus('fallback');
      }
    } catch {
      setBackendStatus('fallback');
    }
  }, [settings.backendUrl]);

  useEffect(() => {
    checkBackendHealth();
  }, [checkBackendHealth]);

  // --- Detect Android APK Native Bridge & Listen for "Hey Jarvis" Wake Events ---
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const bridge = window.JarvisNative;
    if (bridge) {
      setIsAndroidApk(true);
      try {
        const statusJson = bridge.getSystemStatus();
        if (statusJson) {
          setNativeStatus(JSON.parse(statusJson));
        }
      } catch {}
    }

    const handleWakeTriggered = () => {
      // Triggered by native Android JarvisWakeService when "Hey Jarvis" is heard offline
      setActiveView('assistant');
      startListening();
    };

    window.addEventListener('jarvis:wake-detected', handleWakeTriggered);
    return () => window.removeEventListener('jarvis:wake-detected', handleWakeTriggered);
  }, []);

  const toggleAlwaysReadyMode = (enabled) => {
    setSettings((prev) => ({ ...prev, alwaysReadyWakeWord: enabled }));
    if (typeof window !== 'undefined' && window.JarvisNative) {
      try {
        if (enabled) {
          window.JarvisNative.startAlwaysReadyService();
        } else {
          window.JarvisNative.stopAlwaysReadyService();
        }
        const updated = JSON.parse(window.JarvisNative.getSystemStatus() || '{}');
        setNativeStatus((prev) => ({ ...prev, ...updated }));
      } catch (err) {
        setErrorBanner('Native Android Wake Service error: ' + err.message);
      }
    } else if (enabled) {
      setErrorBanner(
        'Always-On Background Wake ("Hey Jarvis") requires the compiled Android APK. In mobile browsers, tap the AI Core to speak.'
      );
    }
  };

  // --- Load Browser Speech Synthesis Voices (Prioritize Male / Calm / Hindi & English) ---
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    const loadVoices = () => {
      const voices = window.speechSynthesis.getVoices();
      if (voices.length > 0) {
        setAvailableVoices(voices);
        setSettings((prev) => {
          if (prev.voiceURI && voices.some((v) => v.voiceURI === prev.voiceURI)) return prev;
          // Prefer British/Indian/US Male professional voices
          const preferred =
            voices.find((v) => /Daniel|Arthur|Ryan|Guy|Rishi|Ravi|Google UK English Male|Microsoft George/i.test(v.name)) ||
            voices.find((v) => v.lang.startsWith('en') && /Male/i.test(v.name)) ||
            voices.find((v) => v.lang.startsWith('en')) ||
            voices[0];
          return preferred ? { ...prev, voiceURI: preferred.voiceURI } : prev;
        });
      }
    };

    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, []);

  // --- Cleanup Speech & Audio on Unmount ---
  useEffect(() => {
    return () => {
      stopSpeaking();
      stopListening();
    };
  }, []);

  // ============================================================================
  // TEXT-TO-SPEECH (TTS) ENGINE WITH INTERRUPT SUPPORT
  // ============================================================================
  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (speakingIntervalRef.current) {
      clearInterval(speakingIntervalRef.current);
      speakingIntervalRef.current = null;
    }
    setAudioLevel(0);
    setCoreStatus((prev) => (prev === 'speaking' ? 'idle' : prev));
  }, []);

  const speakText = useCallback(
    (rawText) => {
      if (!settings.autoSpeak || typeof window === 'undefined' || !('speechSynthesis' in window)) {
        return;
      }
      stopSpeaking();

      // Strip markdown symbols for natural speech
      const cleanText = rawText
        .replace(/```[\s\S]*?```/g, ' Code block provided on screen. ')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/[#>*_-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (!cleanText) return;

      const utterance = new SpeechSynthesisUtterance(cleanText);
      const voices = window.speechSynthesis.getVoices();

      // Match Hindi voice automatically if Devanagari script is detected
      const hasHindi = /[\u0900-\u097F]/.test(cleanText);
      if (hasHindi || settings.language === 'hi-IN') {
        const hindiVoice =
          voices.find((v) => v.lang.includes('hi-IN') && /Hemant|Madhur|Male|Google/i.test(v.name)) ||
          voices.find((v) => v.lang.includes('hi'));
        if (hindiVoice) utterance.voice = hindiVoice;
        utterance.lang = 'hi-IN';
      } else {
        const selectedVoice = voices.find((v) => v.voiceURI === settings.voiceURI);
        if (selectedVoice) utterance.voice = selectedVoice;
        utterance.lang = settings.language === 'hinglish' ? 'en-IN' : settings.language;
      }

      utterance.pitch = settings.voicePitch;
      utterance.rate = settings.voiceRate;
      utterance.volume = settings.voiceVolume;

      utterance.onstart = () => {
        setCoreStatus('speaking');
        // Smooth reactive pulse simulation during TTS playback
        speakingIntervalRef.current = setInterval(() => {
          setAudioLevel(0.25 + Math.random() * 0.55);
        }, 110);
      };

      utterance.onend = () => {
        if (speakingIntervalRef.current) clearInterval(speakingIntervalRef.current);
        setAudioLevel(0);
        setCoreStatus('idle');
      };

      utterance.onerror = () => {
        if (speakingIntervalRef.current) clearInterval(speakingIntervalRef.current);
        setAudioLevel(0);
        setCoreStatus('idle');
      };

      window.speechSynthesis.speak(utterance);
    },
    [settings, stopSpeaking]
  );

  // ============================================================================
  // SPEECH-TO-TEXT (STT) & MICROPHONE ANALYSER
  // ============================================================================
  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
    }
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    setAudioLevel(0);
    setCoreStatus((prev) => (prev === 'listening' ? 'idle' : prev));
  }, []);

  const startListening = async () => {
    setErrorBanner('');
    // Interrupt assistant immediately if speaking
    stopSpeaking();

    const SpeechRecognition =
      const SpeechRecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition;

if (window.Capacitor?.isNativePlatform?.()) {
  try {
    const permission = await SpeechRecognition.requestPermissions();

    if (permission.speechRecognition !== 'granted') {
      setMicPermission('denied');
      setErrorBanner('Speech recognition permission denied.');
      return;
    }

    const result = await SpeechRecognition.start({
      language: settings.language === 'hinglish' ? 'en-IN' : 'hi-IN',
      maxResults: 1,
      partialResults: true,
      popup: true
    });

    const transcript = result.matches?.[0] || '';

    if (transcript) {
      setLiveTranscript(transcript);
      setCoreStatus('idle');
      handleSendMessage(transcript);
    }

    return;
  } catch (error) {
    setErrorBanner('Native voice error: ' + error.message);
    return;
  }
}

      typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);

    if (!SpeechRecognition) {
      setMicPermission('unsupported');
      setErrorBanner('Speech recognition is not supported in this browser. Please use Android Chrome or Desktop Chrome/Edge.');
      return;
    }

    try {
      // Request microphone stream for visual audio-reactivity & explicit permission check
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      setMicPermission('granted');

      const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      audioContextRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);
      analyserRef.current = analyser;

      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      const updateAudioMeter = () => {
        if (!analyserRef.current) return;
        analyserRef.current.getByteFrequencyData(dataArray);
        const avg = dataArray.reduce((acc, v) => acc + v, 0) / dataArray.length;
        setAudioLevel(Math.min(1, avg / 110));
        animFrameRef.current = requestAnimationFrame(updateAudioMeter);
      };
      updateAudioMeter();

      const recognition = new SpeechRecognition();
      recognitionRef.current = recognition;
      recognition.lang = settings.language === 'hinglish' ? 'en-IN' : settings.language;
      recognition.interimResults = true;
      recognition.continuous = false;

      let finalCaptured = '';

      recognition.onstart = () => {
        setCoreStatus('listening');
        setLiveTranscript('');
      };

      recognition.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const transcript = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            finalCaptured += transcript;
          } else {
            interim += transcript;
          }
        }
        setLiveTranscript(finalCaptured || interim);
      };

      recognition.onerror = (event) => {
        if (event.error === 'not-allowed') {
          setMicPermission('denied');
          setErrorBanner('Microphone permission denied. Enable microphone access in your browser site settings.');
        } else if (event.error !== 'aborted' && event.error !== 'no-speech') {
          setErrorBanner(`Voice input error: ${event.error}`);
        }
        stopListening();
      };

      recognition.onend = () => {
        const spokenText = finalCaptured.trim();
        stopListening();
        setLiveTranscript('');
        if (spokenText) {
          handleSendMessage(spokenText);
        }
      };

      recognition.start();
    } catch (err) {
      setMicPermission('denied');
      setErrorBanner('Unable to access microphone. Please allow microphone permissions on your device.');
      stopListening();
    }
  };

  // ============================================================================
  // AI CHAT ENGINE (Connects to Secure Groq Backend OR Built-in Live Fallback)
  // ============================================================================
  const buildSystemInstruction = () => {
    const langDirective = {
      'en-US': 'Respond in clear, polished American/International English.',
      'en-IN': 'Respond in clear, polite English suitable for Indian users.',
      'hi-IN': 'Respond primarily in natural, polite Hindi (Devanagari script), keeping technical terms clear.',
      hinglish: 'Respond in natural Hinglish (conversational Hindi + English in Roman script), matching the user tone politely.',
    }[settings.language] || 'Respond in clear, polite English.';

    const lengthDirective = {
      concise: 'Keep responses brief, direct, and under 3-4 sentences unless code is requested.',
      balanced: 'Provide clear, well-structured, moderately detailed responses.',
      detailed: 'Provide thorough, comprehensive explanations with structured bullet points.',
    }[settings.responseStyle];

    const memoryBlock =
      settings.memoryEnabled && memoryFacts.length > 0
        ? `\nSaved User Context & Memory:\n${memoryFacts.map((f) => `- ${f}`).join('\n')}`
        : '';

    return `You are JARVIS, a calm, polite, highly intelligent personal AI assistant inspired by the classic computer interface.
Address the user respectfully as "${settings.userName}".
${langDirective}
${lengthDirective}
Never pretend to perform physical hardware actions you cannot do, and never invent search URLs or fake facts.${memoryBlock}`;
  };

  const handleSendMessage = async (overrideText) => {
    const query = (typeof overrideText === 'string' ? overrideText : inputText).trim();
    if (!query || coreStatus === 'thinking') return;

    setErrorBanner('');
    stopSpeaking();
    setInputText('');

    const userMsg = {
      id: 'msg-' + Date.now(),
      role: 'user',
      content: query,
      timestamp: Date.now(),
    };

    const assistantMsgId = 'msg-' + (Date.now() + 1);
    const placeholderAssistantMsg = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      timestamp: Date.now() + 1,
      sources: [],
      streaming: true,
    };

    // Update session with user message + empty streaming assistant message
    setSessions((prev) =>
      prev.map((s) => {
        if (s.id !== activeSession.id) return s;
        const isFirstUserMsg = s.messages.filter((m) => m.role === 'user').length === 0;
        return {
          ...s,
          title: isFirstUserMsg ? query.slice(0, 34) + (query.length > 34 ? '...' : '') : s.title,
          updatedAt: Date.now(),
          messages: [...s.messages, userMsg, placeholderAssistantMsg],
        };
      })
    );

    setCoreStatus('thinking');
    const needsSearch =
      settings.webSearchEnabled &&
      /\b(latest|news|today|weather|price|score|current|2025|2026|who won|search|live|update)\b/i.test(query);
    if (needsSearch) setIsSearchingWeb(true);

    const historyForApi = [...activeSession.messages, userMsg]
      .slice(-12)
      .map((m) => ({ role: m.role, content: m.content }));

    try {
      let fullReply = '';
      let sources = [];

      // 1. Try Secure Node/Express Groq Backend First
      const activeBackendUrl = (settings.backendUrl || getDefaultBackendUrl()).replace(/\/$/, '');
      if (backendStatus === 'online' && activeBackendUrl) {
        abortControllerRef.current = new AbortController();
        const response = await fetch(`${activeBackendUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: abortControllerRef.current.signal,
          body: JSON.stringify({
            messages: historyForApi,
            systemPrompt: buildSystemInstruction(),
            useSearch: settings.webSearchEnabled,
            language: settings.language,
          }),
        });

        if (!response.ok) {
          const errData = await response.json().catch(() => ({}));
          throw new Error(errData.error || `Server responded with status ${response.status}`);
        }

        // Handle SSE Streaming from Groq Express Backend
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            if (!line.startsWith('data: ')) continue;
            const payload = line.slice(6).trim();
            if (payload === '[DONE]') continue;
            try {
              const parsed = JSON.parse(payload);
              if (parsed.token) {
                fullReply += parsed.token;
                setSessions((prev) =>
                  prev.map((s) =>
                    s.id === activeSession.id
                      ? {
                          ...s,
                          messages: s.messages.map((m) =>
                            m.id === assistantMsgId ? { ...m, content: fullReply } : m
                          ),
                        }
                      : s
                  )
                );
              }
              if (parsed.sources) {
                sources = parsed.sources;
              }
              if (parsed.error) {
                throw new Error(parsed.error);
              }
            } catch (streamParseErr) {
              if (streamParseErr.message && !streamParseErr.message.includes('JSON')) {
                throw streamParseErr;
              }
            }
          }
        }
      } else if (settings.useDirectDemoFallback) {
        // 2. Built-in Live AI Fallback (Gemini API with optional Google Search Grounding)
        const apiKey = '';
        const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent?key=${apiKey}`;

        const geminiContents = historyForApi.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }],
        }));

        const payload = {
          contents: geminiContents,
          systemInstruction: { parts: [{ text: buildSystemInstruction() }] },
          ...(settings.webSearchEnabled ? { tools: [{ google_search: {} }] } : {}),
        };

        const res = await fetch(apiUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        if (!res.ok) {
          throw new Error(
            activeBackendUrl
              ? `Cannot reach Groq backend at ${activeBackendUrl}. Open CONFIG and verify your deployed cloud URL.`
              : 'No cloud Groq backend URL set. Open CONFIG → Backend API Endpoint and paste your deployed Render/Railway URL.'
          );
        }

        const data = await res.json();
        const candidate = data?.candidates?.[0];
        fullReply =
          candidate?.content?.parts?.map((p) => p.text).join('') ||
          'I apologize, I could not formulate a response at this moment.';

        const attributions = candidate?.groundingMetadata?.groundingAttributions || [];
        sources = attributions
          .map((a) => ({ title: a.web?.title, url: a.web?.uri }))
          .filter((s) => s.title && s.url);

        // Smooth simulated streaming reveal for crisp HUD feel
        const words = fullReply.split(' ');
        let built = '';
        for (let i = 0; i < words.length; i += 3) {
          built += (i === 0 ? '' : ' ') + words.slice(i, i + 3).join(' ');
          const snapshot = built;
          setSessions((prev) =>
            prev.map((s) =>
              s.id === activeSession.id
                ? {
                    ...s,
                    messages: s.messages.map((m) =>
                      m.id === assistantMsgId ? { ...m, content: snapshot } : m
                    ),
                  }
                : s
            )
          );
          await new Promise((r) => setTimeout(r, 18));
        }
      } else {
        throw new Error(
          'Local Groq backend is offline and Live Fallback is disabled. Start server.js or enable fallback in Settings.'
        );
      }

      // Finalize assistant message
      setSessions((prev) =>
        prev.map((s) =>
          s.id === activeSession.id
            ? {
                ...s,
                updatedAt: Date.now(),
                messages: s.messages.map((m) =>
                  m.id === assistantMsgId
                    ? { ...m, content: fullReply, sources, streaming: false }
                    : m
                ),
              }
            : s
        )
      );

      setIsSearchingWeb(false);
      setCoreStatus('idle');
      speakText(fullReply);
    } catch (err) {
      setIsSearchingWeb(false);
      setCoreStatus('idle');
      setErrorBanner(err.message || 'Communication error with AI core.');
      setSessions((prev) =>
        prev.map((s) =>
          s.id === activeSession.id
            ? {
                ...s,
                messages: s.messages.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        content: `**System Notice:** ${err.message || 'Unable to reach AI server.'}`,
                        streaming: false,
                      }
                    : m
                ),
              }
            : s
        )
      );
    }
  };

  // ============================================================================
  // SESSION MANAGEMENT (New, Rename, Delete, Clear)
  // ============================================================================
  const createNewSession = () => {
    stopSpeaking();
    const newSess = {
      id: 'session-' + Date.now(),
      title: `Session ${sessions.length + 1}`,
      updatedAt: Date.now(),
      messages: [
        {
          id: 'init-' + Date.now(),
          role: 'assistant',
          content: `New neural thread initialized, ${settings.userName}. How may I help?`,
          timestamp: Date.now(),
          sources: [],
        },
      ],
    };
    setSessions((prev) => [newSess, ...prev]);
    setActiveSessionId(newSess.id);
    setActiveView('assistant');
    setSidebarOpen(false);
  };

  const deleteSession = (id, e) => {
    e.stopPropagation();
    if (sessions.length === 1) {
      // Reset single session instead of leaving empty array
      const resetSess = {
        id: 'session-' + Date.now(),
        title: 'Primary Neural Link',
        updatedAt: Date.now(),
        messages: [
          {
            id: 'reset-' + Date.now(),
            role: 'assistant',
            content: `Conversation cleared, ${settings.userName}. Ready for new directives.`,
            timestamp: Date.now(),
            sources: [],
          },
        ],
      };
      setSessions([resetSess]);
      setActiveSessionId(resetSess.id);
      return;
    }
    const filtered = sessions.filter((s) => s.id !== id);
    setSessions(filtered);
    if (activeSessionId === id) {
      setActiveSessionId(filtered[0].id);
    }
  };

  const saveRenameSession = (id) => {
    if (editingTitle.trim()) {
      setSessions((prev) =>
        prev.map((s) => (s.id === id ? { ...s, title: editingTitle.trim() } : s))
      );
    }
    setEditingSessionId(null);
  };

  const clearAllHistory = () => {
    const fresh = {
      id: 'session-' + Date.now(),
      title: 'Primary Neural Link',
      updatedAt: Date.now(),
      messages: [
        {
          id: 'fresh-' + Date.now(),
          role: 'assistant',
          content: `All historical logs purged, ${settings.userName}. Standing by.`,
          timestamp: Date.now(),
          sources: [],
        },
      ],
    };
    setSessions([fresh]);
    setActiveSessionId(fresh.id);
  };

  const copyMessage = (id, text) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleCoreTap = () => {
    if (coreStatus === 'speaking') {
      stopSpeaking();
    } else if (coreStatus === 'listening') {
      stopListening();
    } else {
      startListening();
    }
  };

  // ============================================================================
  // RENDER
  // ============================================================================
  return (
    <div className="min-h-screen bg-[#020611] text-slate-100 flex flex-col font-sans selection:bg-cyan-500/30 selection:text-cyan-100 overflow-x-hidden">
      {/* Keyframe animations for rotating HUD rings */}
      <style>{`
        @keyframes spinClockwise {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes spinCounterClockwise {
          from { transform: rotate(360deg); }
          to { transform: rotate(0deg); }
        }
        /* Custom subtle scrollbar */
        ::-webkit-scrollbar { width: 5px; height: 5px; }
        ::-webkit-scrollbar-track { background: #020611; }
        ::-webkit-scrollbar-thumb { background: rgba(0, 240, 255, 0.25); border-radius: 9999px; }
      `}</style>

      {/* Ambient Grid Overlay */}
      <div
        className="fixed inset-0 pointer-events-none opacity-20"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(0, 240, 255, 0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(0, 240, 255, 0.08) 1px, transparent 1px)',
          backgroundSize: '36px 36px',
        }}
      />

      {/* ======================================================================
          TOP TELEMETRY HUD HEADER
      ====================================================================== */}
      <header className="sticky top-0 z-30 bg-[#030919]/90 backdrop-blur-md border-b border-cyan-500/20 px-3 sm:px-6 py-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="p-2 rounded-lg bg-slate-900/90 border border-cyan-500/25 text-cyan-400 hover:bg-cyan-500/10 transition"
            aria-label="Toggle Conversations"
          >
            <MessageSquare className="w-4 h-4" />
          </button>

          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono font-bold tracking-[0.22em] text-sm sm:text-base text-white">
                J.A.R.V.I.S.
              </span>
              <span className="hidden sm:inline-block text-[10px] font-mono px-2 py-0.5 rounded bg-cyan-500/10 border border-cyan-500/30 text-cyan-300">
                MK-VII NEURAL HUD
              </span>
            </div>
            <p className="text-[10px] font-mono text-slate-400 tracking-wider">
              USER: <span className="text-cyan-300 uppercase">{settings.userName}</span> // LANG:{' '}
              <span className="text-cyan-300 uppercase">{settings.language}</span>
            </p>
          </div>
        </div>

        {/* Center/Right Mini HUD Status Modules */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Backend / Neural Link Indicator */}
          <div
            title={
              backendStatus === 'online'
                ? 'Connected to Secure Groq Express Backend'
                : 'Using Live Built-In Neural Link (Start Express server for Groq)'
            }
            className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-900/90 border border-cyan-500/20 text-[11px] font-mono"
          >
            <Cpu className="w-3.5 h-3.5 text-cyan-400" />
            <span className="text-slate-300">
              {backendStatus === 'online' ? 'GROQ-API: ONLINE' : 'NEURAL-LINK: ACTIVE'}
            </span>
          </div>

          {/* Live Telemetry Clock */}
          <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-900/90 border border-cyan-500/20 text-[11px] font-mono text-cyan-300">
            <Clock className="w-3.5 h-3.5 text-cyan-400" />
            <span>{clockStr}</span>
          </div>

          {/* Always Ready ("Hey Jarvis") Quick Pill */}
          <button
            type="button"
            onClick={() => toggleAlwaysReadyMode(!settings.alwaysReadyWakeWord)}
            title="Toggle Always-Ready Offline Wake Word ('Hey Jarvis')"
            className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-mono flex items-center gap-1.5 transition ${
              settings.alwaysReadyWakeWord
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.25)]'
                : 'bg-slate-900/90 border-cyan-500/25 text-slate-400 hover:text-cyan-300'
            }`}
          >
            <Radio className={`w-3.5 h-3.5 ${settings.alwaysReadyWakeWord ? 'animate-pulse text-emerald-400' : ''}`} />
            <span className="hidden md:inline">
              {settings.alwaysReadyWakeWord ? 'HEY JARVIS: ON' : 'WAKE: OFF'}
            </span>
          </button>

          {/* New Chat Quick Action */}
          <button
            type="button"
            onClick={createNewSession}
            className="p-2 sm:px-3 sm:py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-300 text-xs font-mono flex items-center gap-1.5 transition"
            title="New Conversation"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">NEW</span>
          </button>

          {/* Settings Toggle */}
          <button
            type="button"
            onClick={() => setActiveView(activeView === 'settings' ? 'assistant' : 'settings')}
            className={`p-2 rounded-lg border text-xs font-mono flex items-center gap-1.5 transition ${
              activeView === 'settings'
                ? 'bg-cyan-500 text-slate-950 border-cyan-400 font-semibold'
                : 'bg-slate-900/90 border-cyan-500/25 text-cyan-300 hover:bg-cyan-500/10'
            }`}
            aria-label="Settings"
          >
            <Settings className="w-4 h-4" />
            <span className="hidden sm:inline">{activeView === 'settings' ? 'HUD' : 'CONFIG'}</span>
          </button>
        </div>
      </header>

      {/* ======================================================================
          SLIDE-OVER CONVERSATION DRAWER
      ====================================================================== */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 flex">
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-sm"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative z-50 w-72 max-w-[82vw] bg-[#040c1e] border-r border-cyan-500/30 flex flex-col h-full shadow-2xl">
            <div className="p-4 border-b border-cyan-500/20 flex items-center justify-between">
              <span className="font-mono text-xs tracking-widest uppercase text-cyan-400">
                NEURAL ARCHIVES ({sessions.length})
              </span>
              <button
                onClick={() => setSidebarOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3">
              <button
                onClick={createNewSession}
                className="w-full py-2.5 px-3 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 font-mono text-xs flex items-center justify-center gap-2 transition"
              >
                <Plus className="w-4 h-4" /> INITIALIZE NEW THREAD
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-3 space-y-1.5">
              {sessions.map((sess) => {
                const isActive = sess.id === activeSession?.id;
                return (
                  <div
                    key={sess.id}
                    onClick={() => {
                      setActiveSessionId(sess.id);
                      setActiveView('assistant');
                      setSidebarOpen(false);
                    }}
                    className={`group p-2.5 rounded-lg border cursor-pointer transition flex items-center justify-between gap-2 ${
                      isActive
                        ? 'bg-cyan-500/15 border-cyan-400/50 text-white'
                        : 'bg-slate-900/50 border-slate-800/80 text-slate-300 hover:border-cyan-500/30'
                    }`}
                  >
                    {editingSessionId === sess.id ? (
                      <div className="flex items-center gap-1 flex-1" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="text"
                          value={editingTitle}
                          onChange={(e) => setEditingTitle(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && saveRenameSession(sess.id)}
                          className="w-full bg-slate-950 border border-cyan-400 rounded px-2 py-1 text-xs text-white focus:outline-none"
                          autoFocus
                        />
                        <button
                          onClick={() => saveRenameSession(sess.id)}
                          className="p-1 text-emerald-400 hover:bg-slate-800 rounded"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="truncate flex-1">
                          <div className="text-xs font-medium truncate">{sess.title}</div>
                          <div className="text-[10px] font-mono text-slate-500">
                            {sess.messages.length} msgs
                          </div>
                        </div>
                        <div className="flex items-center gap-1 opacity-80 sm:opacity-0 group-hover:opacity-100 transition">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingSessionId(sess.id);
                              setEditingTitle(sess.title);
                            }}
                            className="p-1 text-slate-400 hover:text-cyan-300 rounded"
                            title="Rename"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={(e) => deleteSession(sess.id, e)}
                            className="p-1 text-slate-400 hover:text-rose-400 rounded"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="p-3 border-t border-cyan-500/20 text-[10px] font-mono text-slate-500 flex items-center justify-between">
              <span>LOCAL STORAGE ISOLATED</span>
              <Shield className="w-3.5 h-3.5 text-cyan-500/70" />
            </div>
          </aside>
        </div>
      )}

      {/* ======================================================================
          MAIN WORKSPACE: SETTINGS VIEW OR ASSISTANT HUD VIEW
      ====================================================================== */}
      {activeView === 'settings' ? (
        <main className="relative z-10 flex-1 max-w-3xl w-full mx-auto px-4 py-6 space-y-6">
          <div className="flex items-center justify-between border-b border-cyan-500/25 pb-3">
            <div>
              <h1 className="text-lg font-mono font-bold tracking-wider text-cyan-300">
                SYSTEM CONFIGURATION & MEMORY
              </h1>
              <p className="text-xs text-slate-400">
                Customize JARVIS voice synthesis, language, memory, and server connection.
              </p>
            </div>
            <button
              onClick={() => setActiveView('assistant')}
              className="px-3 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/40 text-cyan-300 text-xs font-mono hover:bg-cyan-500/25"
            >
              RETURN TO CORE
            </button>
          </div>

          {/* Identity & Language */}
          <section className="p-4 rounded-xl bg-[#050d21]/90 border border-cyan-500/25 space-y-4">
            <h2 className="text-xs font-mono uppercase tracking-widest text-cyan-400 flex items-center gap-2">
              <User className="w-4 h-4" /> Identity & Linguistic Matrix
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Preferred Form of Address</label>
                <input
                  type="text"
                  value={settings.userName}
                  onChange={(e) => setSettings({ ...settings, userName: e.target.value })}
                  placeholder="e.g., Sir, Boss, Alex"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-cyan-500/30 text-sm text-white focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">Primary Language Mode</label>
                <select
                  value={settings.language}
                  onChange={(e) => setSettings({ ...settings, language: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-cyan-500/30 text-sm text-white focus:outline-none focus:border-cyan-400"
                >
                  <option value="en-IN">English (India / Calm Neutral)</option>
                  <option value="en-US">English (International)</option>
                  <option value="hi-IN">Hindi (हिन्दी)</option>
                  <option value="hinglish">Hinglish (Hindi + English)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">Response Detail Level</label>
                <select
                  value={settings.responseStyle}
                  onChange={(e) => setSettings({ ...settings, responseStyle: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-cyan-500/30 text-sm text-white focus:outline-none focus:border-cyan-400"
                >
                  <option value="concise">Concise (Fast Tactical Replies)</option>
                  <option value="balanced">Balanced (Clear & Structured)</option>
                  <option value="detailed">Detailed (Comprehensive Analysis)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">HUD Accent Spectrum</label>
                <select
                  value={settings.hudTheme}
                  onChange={(e) => setSettings({ ...settings, hudTheme: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-cyan-500/30 text-sm text-white focus:outline-none focus:border-cyan-400"
                >
                  <option value="cyan">Arc Electric Cyan (Default)</option>
                  <option value="cobalt">Deep Cobalt Blue</option>
                  <option value="emerald">Tactical Matrix Emerald</option>
                </select>
              </div>
            </div>
          </section>

          {/* Voice Synthesis Settings */}
          <section className="p-4 rounded-xl bg-[#050d21]/90 border border-cyan-500/25 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-mono uppercase tracking-widest text-cyan-400 flex items-center gap-2">
                <Volume2 className="w-4 h-4" /> Vocal Synthesis Module
              </h2>
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.autoSpeak}
                  onChange={(e) => setSettings({ ...settings, autoSpeak: e.target.checked })}
                  className="accent-cyan-400 w-4 h-4"
                />
                Auto-Speak Responses
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs text-slate-400 mb-1">
                  Voice Profile (Select Male / Calm Voice Available on Device)
                </label>
                <select
                  value={settings.voiceURI}
                  onChange={(e) => setSettings({ ...settings, voiceURI: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-cyan-500/30 text-sm text-white focus:outline-none focus:border-cyan-400"
                >
                  {availableVoices.length === 0 && (
                    <option value="">System Default Synthesizer</option>
                  )}
                  {availableVoices.map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="flex justify-between text-xs text-slate-400 mb-1">
                  <span>Speech Rate (Speed)</span>
                  <span className="font-mono text-cyan-300">{settings.voiceRate.toFixed(2)}x</span>
                </label>
                <input
                  type="range"
                  min="0.7"
                  max="1.4"
                  step="0.05"
                  value={settings.voiceRate}
                  onChange={(e) => setSettings({ ...settings, voiceRate: parseFloat(e.target.value) })}
                  className="w-full accent-cyan-400"
                />
              </div>

              <div>
                <label className="flex justify-between text-xs text-slate-400 mb-1">
                  <span>Output Volume</span>
                  <span className="font-mono text-cyan-300">{Math.round(settings.voiceVolume * 100)}%</span>
                </label>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={settings.voiceVolume}
                  onChange={(e) =>
                    setSettings({ ...settings, voiceVolume: parseFloat(e.target.value) })
                  }
                  className="w-full accent-cyan-400"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                speakText(`Systems calibrated, ${settings.userName}. Vocal synthesis is operating within normal parameters.`)
              }
              className="px-3.5 py-2 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-xs font-mono flex items-center gap-2"
            >
              <Radio className="w-3.5 h-3.5" /> TEST VOICE CALIBRATION
            </button>
          </section>

          {/* Android APK Always-On Wake Word ("Hey Jarvis") Control */}
          <section className="p-4 rounded-xl bg-[#050d21]/90 border border-cyan-500/25 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-xs font-mono uppercase tracking-widest text-cyan-400 flex items-center gap-2">
                  <Activity className="w-4 h-4" /> Always Ready Mode — Wake Phrase: "Hey Jarvis"
                </h2>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Offline low-power wake-word listener via Android Foreground Service (zero cloud audio streaming).
                </p>
              </div>
              <button
                type="button"
                onClick={() => toggleAlwaysReadyMode(!settings.alwaysReadyWakeWord)}
                className={`px-3.5 py-1.5 rounded-lg font-mono text-xs border transition shrink-0 ${
                  settings.alwaysReadyWakeWord
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                    : 'bg-slate-900 border-cyan-500/30 text-slate-300'
                }`}
              >
                {settings.alwaysReadyWakeWord ? 'ENABLED (ON)' : 'DISABLED (OFF)'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div className="p-2.5 rounded-lg bg-slate-950/90 border border-slate-800 flex items-center justify-between">
                <span className="text-slate-300">1. Runtime Environment</span>
                <span className="font-mono text-[11px] text-cyan-300">
                  {isAndroidApk ? 'ANDROID APK NATIVE' : 'WEB / PWA BROWSER'}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-950/90 border border-slate-800 flex items-center justify-between">
                <span className="text-slate-300">2. Foreground Mic Service</span>
                <span className={`font-mono text-[11px] ${nativeStatus.serviceRunning ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {nativeStatus.serviceRunning ? 'ACTIVE' : 'STANDBY'}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-950/90 border border-slate-800 flex items-center justify-between">
                <span className="text-slate-300">3. Offline Wake Engine</span>
                <span className={`font-mono text-[11px] ${nativeStatus.offlineEngineReady ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {nativeStatus.offlineEngineReady ? 'MODEL LOADED' : 'REQUIRES APK MODEL'}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-950/90 border border-slate-800 flex items-center justify-between">
                <span className="text-slate-300">4. Battery Optimization</span>
                <button
                  type="button"
                  onClick={() => window.JarvisNative?.requestBatteryExemption?.()}
                  className="font-mono text-[11px] text-cyan-400 underline"
                >
                  {nativeStatus.batteryUnrestricted ? 'UNRESTRICTED' : 'CONFIGURE'}
                </button>
              </div>
            </div>

            {isAndroidApk && (
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => window.JarvisNative?.requestAllPermissions?.()}
                  className="px-3 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/40 text-cyan-300 text-xs font-mono"
                >
                  GRANT MIC, NOTIFICATION & OVERLAY PERMISSIONS
                </button>
              </div>
            )}
          </section>

          {/* Web Search & Backend Server */}
          <section className="p-4 rounded-xl bg-[#050d21]/90 border border-cyan-500/25 space-y-4">
            <h2 className="text-xs font-mono uppercase tracking-widest text-cyan-400 flex items-center gap-2">
              <Globe className="w-4 h-4" /> Web Search & Secure Groq Backend
            </h2>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-lg bg-slate-950/80 border border-slate-800">
              <div>
                <div className="text-xs font-medium text-white">Live Internet Search Grounding</div>
                <div className="text-[11px] text-slate-400">
                  Allows JARVIS to query live web data and cite verified sources.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.webSearchEnabled}
                onChange={(e) => setSettings({ ...settings, webSearchEnabled: e.target.checked })}
                className="accent-cyan-400 w-4 h-4"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Backend API Endpoint (Node.js / Express Groq Server)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={settings.backendUrl}
                  onChange={(e) => setSettings({ ...settings, backendUrl: e.target.value })}
                  className="flex-1 px-3 py-2 rounded-lg bg-slate-950 border border-cyan-500/30 text-xs font-mono text-white"
                />
                <button
                  type="button"
                  onClick={checkBackendHealth}
                  className="px-3 py-2 rounded-lg bg-slate-900 border border-cyan-500/30 text-cyan-300 text-xs font-mono flex items-center gap-1.5 hover:bg-cyan-500/10"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> PING
                </button>
              </div>
              <p className="mt-1.5 text-[11px] font-mono text-slate-400">
                Status:{' '}
                {backendStatus === 'online' ? (
                  <span className="text-emerald-400">
                    CONNECTED TO EXPRESS SERVER ({serverCapabilities.groqConfigured ? 'GROQ KEY READY' : 'MISSING GROQ_API_KEY'} •{' '}
                    {serverCapabilities.searchConfigured ? 'WEB SEARCH READY' : 'SEARCH KEY NOT SET'})
                  </span>
                ) : (
                  <span className="text-amber-400">
                    EXPRESS SERVER OFFLINE (Using Built-in Live AI Fallback)
                  </span>
                )}
              </p>
            </div>
          </section>

          {/* Memory & Privacy Control */}
          <section className="p-4 rounded-xl bg-[#050d21]/90 border border-cyan-500/25 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-mono uppercase tracking-widest text-cyan-400 flex items-center gap-2">
                <Shield className="w-4 h-4" /> User-Controlled Memory Vault
              </h2>
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.memoryEnabled}
                  onChange={(e) => setSettings({ ...settings, memoryEnabled: e.target.checked })}
                  className="accent-cyan-400 w-4 h-4"
                />
                Memory Active
              </label>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={newMemoryInput}
                onChange={(e) => setNewMemoryInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newMemoryInput.trim()) {
                    setMemoryFacts([...memoryFacts, newMemoryInput.trim()]);
                    setNewMemoryInput('');
                  }
                }}
                placeholder="Add a persistent fact (e.g., I am a software developer in India)"
                className="flex-1 px-3 py-2 rounded-lg bg-slate-950 border border-cyan-500/30 text-xs text-white"
              />
              <button
                type="button"
                onClick={() => {
                  if (newMemoryInput.trim()) {
                    setMemoryFacts([...memoryFacts, newMemoryInput.trim()]);
                    setNewMemoryInput('');
                  }
                }}
                className="px-3 py-2 rounded-lg bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 text-xs font-mono"
              >
                STORE
              </button>
            </div>

            <div className="space-y-1.5">
              {memoryFacts.map((fact, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-950/90 border border-slate-800 text-xs text-slate-300"
                >
                  <span>{fact}</span>
                  <button
                    onClick={() => setMemoryFacts(memoryFacts.filter((_, i) => i !== idx))}
                    className="text-slate-500 hover:text-rose-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="pt-2 border-t border-slate-800 flex justify-between items-center">
              <span className="text-xs text-slate-400">Purge all local conversation threads</span>
              <button
                type="button"
                onClick={clearAllHistory}
                className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 text-xs font-mono"
              >
                CLEAR ALL HISTORY
              </button>
            </div>
          </section>
        </main>
      ) : (
        /* ====================================================================
            MAIN JARVIS ASSISTANT INTERFACE (Persistent AI Core + HUD Chat)
        ==================================================================== */
        <main className="relative z-10 flex-1 flex flex-col max-w-4xl w-full mx-auto px-3 sm:px-6 pb-3">
          {/* Persistent Circular AI Core Section */}
          <section className="shrink-0 pt-1 pb-2 flex flex-col items-center">
            <JarvisCore
              status={coreStatus}
              audioLevel={audioLevel}
              theme={settings.hudTheme}
              onClick={handleCoreTap}
            />

            {/* Live Waveform & Voice Controls Bar */}
            <div className="mt-2 flex flex-wrap items-center justify-center gap-2 min-h-[32px]">
              <AudioWaveform
                active={coreStatus === 'listening' || coreStatus === 'speaking'}
                level={audioLevel}
                mode={coreStatus}
                theme={settings.hudTheme}
              />

              {coreStatus === 'speaking' && (
                <button
                  type="button"
                  onClick={stopSpeaking}
                  className="px-3 py-1 rounded-full bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 text-[11px] font-mono flex items-center gap-1.5 transition"
                >
                  <VolumeX className="w-3.5 h-3.5" /> STOP SPEAKING
                </button>
              )}

              {isSearchingWeb && (
                <div className="px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-500/40 text-cyan-300 text-[11px] font-mono flex items-center gap-1.5 animate-pulse">
                  <Search className="w-3 h-3" /> SCANNING GLOBAL WEB...
                </div>
              )}

              {micPermission === 'granted' && coreStatus === 'listening' && (
                <div className="px-2.5 py-1 rounded-full bg-sky-500/15 border border-sky-400/40 text-sky-300 text-[10px] font-mono">
                  MIC LIVE
                </div>
              )}
            </div>

            {/* Live Interim Speech Transcript */}
            {liveTranscript && (
              <div className="mt-2 px-4 py-1.5 rounded-lg bg-slate-900/90 border border-cyan-500/30 text-xs font-mono text-cyan-200 max-w-md text-center">
                “{liveTranscript}...”
              </div>
            )}
          </section>

          {/* Error Notification Banner */}
          {errorBanner && (
            <div className="mb-2 px-3.5 py-2 rounded-lg bg-rose-950/80 border border-rose-500/40 text-rose-200 text-xs flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{errorBanner}</span>
              </div>
              <button onClick={() => setErrorBanner('')} className="text-rose-300 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Conversation Stream Panel */}
          <section className="flex-1 min-h-[220px] max-h-[46vh] sm:max-h-[48vh] overflow-y-auto rounded-2xl bg-[#040b1c]/85 border border-cyan-500/20 backdrop-blur-md p-3 sm:p-4 space-y-3 shadow-[inset_0_0_30px_rgba(0,240,255,0.03)]">
            {(activeSession?.messages || []).map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[90%] sm:max-w-[82%] rounded-2xl px-3.5 py-2.5 border ${
                      isUser
                        ? 'bg-cyan-500/15 border-cyan-400/35 text-cyan-50 rounded-br-sm'
                        : 'bg-slate-900/90 border-slate-800 text-slate-200 rounded-bl-sm'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-4 mb-1">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-cyan-400/80">
                        {isUser ? settings.userName : 'JARVIS'}
                      </span>
                      {!isUser && msg.content && (
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => speakText(msg.content)}
                            className="text-slate-400 hover:text-cyan-300 p-0.5"
                            title="Read Aloud"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => copyMessage(msg.id, msg.content)}
                            className="text-slate-400 hover:text-cyan-300 p-0.5"
                            title="Copy Response"
                          >
                            {copiedId === msg.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      )}
                    </div>

                    {isUser ? (
                      <p className="text-sm leading-relaxed whitespace-pre-wrap">{msg.content}</p>
                    ) : (
                      <>
                        {msg.content ? (
                          <FormattedMessage text={msg.content} accentClass={theme.textAccent} />
                        ) : (
                          <div className="flex items-center gap-1.5 py-1 text-xs font-mono text-cyan-400">
                            <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-ping" />
                            SYNTHESIZING RESPONSE...
                          </div>
                        )}

                        {/* Web Search Verified Source Links */}
                        {msg.sources && msg.sources.length > 0 && (
                          <div className="mt-2.5 pt-2 border-t border-cyan-500/15">
                            <div className="text-[10px] font-mono uppercase tracking-wider text-cyan-400 mb-1 flex items-center gap-1">
                              <Globe className="w-3 h-3" /> VERIFIED SOURCES
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {msg.sources.slice(0, 4).map((src, idx) => (
                                <a
                                  key={idx}
                                  href={src.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-950 border border-cyan-500/25 text-[11px] text-cyan-300 hover:border-cyan-400 truncate max-w-[210px]"
                                >
                                  <span className="truncate">{src.title}</span>
                                  <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                </a>
                              ))}
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
            <div ref={chatEndRef} />
          </section>

          {/* Bottom Command Input Deck */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendMessage();
            }}
            className="mt-3 shrink-0 flex items-center gap-2 bg-[#050e24]/95 border border-cyan-500/35 rounded-2xl p-1.5 sm:p-2 shadow-[0_0_25px_rgba(0,240,255,0.1)]"
          >
            {/* Microphone Voice Trigger */}
            <button
              type="button"
              onClick={coreStatus === 'listening' ? stopListening : startListening}
              aria-label={coreStatus === 'listening' ? 'Stop Listening' : 'Start Voice Input'}
              className={`p-3 rounded-xl border transition shrink-0 ${
                coreStatus === 'listening'
                  ? 'bg-rose-500/25 border-rose-400 text-rose-300 animate-pulse'
                  : 'bg-cyan-500/15 hover:bg-cyan-500/25 border-cyan-500/35 text-cyan-300'
              }`}
            >
              {coreStatus === 'listening' ? (
                <MicOff className="w-5 h-5" />
              ) : (
                <Mic className="w-5 h-5" />
              )}
            </button>

            {/* Web Search Quick Toggle */}
            <button
              type="button"
              onClick={() =>
                setSettings({ ...settings, webSearchEnabled: !settings.webSearchEnabled })
              }
              title={
                settings.webSearchEnabled ? 'Web Search Enabled' : 'Web Search Disabled'
              }
              className={`p-2.5 rounded-xl border transition shrink-0 ${
                settings.webSearchEnabled
                  ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                  : 'bg-slate-900 border-slate-800 text-slate-500'
              }`}
            >
              <Globe className="w-4 h-4" />
            </button>

            {/* Command Input */}
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={`Enter directive for JARVIS (${settings.language === 'hi-IN' ? 'हिन्दी' : settings.language === 'hinglish' ? 'Hinglish' : 'English'})...`}
              className="flex-1 bg-transparent text-sm text-white placeholder-slate-500 px-2 py-2 focus:outline-none min-w-0"
            />

            {/* Send Button */}
            <button
              type="submit"
              disabled={!inputText.trim() || coreStatus === 'thinking'}
              aria-label="Send Directive"
              className="p-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:bg-slate-800 disabled:text-slate-600 text-slate-950 font-semibold transition shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </main>
      )}
    </div>
  );
}

export default function App() {
  return (
    <JarvisErrorBoundary>
      <JarvisAssistantContent />
    </JarvisErrorBoundary>
  );
}
