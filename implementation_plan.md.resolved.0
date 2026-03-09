# PodcastAI Assistant — Frontend Implementation Plan

Build a premium React + Vite frontend for the **PodcastAI Assistant**, a real-time audio processing app for two-person podcast sessions. The app captures live audio, displays real-time transcriptions, and delivers AI-generated suggestions to hosts.

## Proposed Changes

### 1. Project Scaffold

#### [NEW] Project root at `/Users/shivaranjiniv/.gemini/antigravity/scratch/podcastai-frontend/`

- Scaffold with `npx -y create-vite@latest ./ --template react`
- Install router: `react-router-dom`
- No additional UI library — vanilla CSS with a custom design system

---

### 2. Design System & Global Styles

#### [NEW] `src/index.css`

Custom design tokens for a **dark, premium podcast studio** aesthetic:
- Color palette: deep charcoal backgrounds, vibrant accent gradients (purple → cyan), soft neutrals for text
- Typography: Google Font **Inter** for UI, **Space Grotesk** for headings
- Glassmorphism cards, smooth transitions, micro-animations
- Responsive breakpoints

---

### 3. API Service Layer

#### [NEW] `src/services/api.js`

- Centralized `fetch` wrapper with JWT injection from in-memory storage
- Functions for all HTTP endpoints:
  - `register(name, email, password)`
  - `login(email, password)`
  - `createSession(title, hostAName, hostBName, language)`
  - `joinSession(joinCode, hostRole)`
  - `requestSuggestion(sessionId, hostId, context)`
  - `getTranscript(sessionId, { limit, offset, hostId })`
- Error handling matching the global error response format

#### [NEW] `src/services/websocket.js`

- WebSocket client class with:
  - Auth via query params (`token`, `sessionId`, `hostId`)
  - Send methods: `sendAudioChunk(blob)`, `requestSuggestion()`, `ping()`
  - Event handlers: `onTranscriptionUpdate`, `onSuggestionAudio`, `onError`, `onConnectionConfirmed`
  - Auto-reconnect (up to 3 attempts per 30 seconds)
  - Ping/pong keepalive

#### [NEW] `src/services/auth.js`

- In-memory JWT storage (never localStorage per API contract notes)
- `getToken()`, `setToken()`, `clearToken()`, `isAuthenticated()`
- Store user info in memory

---

### 4. Routing & Layout

#### [NEW] `src/App.jsx`

- React Router setup with routes:
  - `/login` — Login page
  - `/register` — Register page
  - `/dashboard` — Session management (protected)
  - `/session/:sessionId` — Live session (protected)
- Protected route wrapper that redirects to `/login` if not authenticated

#### [NEW] `src/components/Layout.jsx`

- App shell with animated sidebar/nav, content area
- Responsive navigation

---

### 5. Auth Pages

#### [NEW] `src/pages/Login.jsx`

- Email + password form with validation
- Calls `api.login()`, stores JWT, redirects to `/dashboard`
- Link to register page
- Loading states, error toast

#### [NEW] `src/pages/Register.jsx`

- Name + email + password form with validation
- Calls `api.register()`, redirects to `/login` on success
- Link to login page

---

### 6. Dashboard Page

#### [NEW] `src/pages/Dashboard.jsx`

- **Create Session** card: form with title, host A name, host B name, language selector
- **Join Session** card: join code input
- Displays created session's join code for sharing
- Session cards with status indicators
- Navigates to `/session/:sessionId` on session start/join

---

### 7. Live Session Page (Core Feature)

#### [NEW] `src/pages/Session.jsx`

The main podcast recording interface:

- **Header**: Session title, live indicator, timer
- **Transcript Panel**: Real-time scrolling transcript with host labels (color-coded Host A / Host B), interim vs. final text styling
- **Audio Controls**: Record/Stop button, mic level indicator
- **AI Suggestion Panel**: "HELP" button to request suggestions, suggestion playback area
- **Connection Status**: WebSocket connection indicator, reconnection state

Audio handling:
- Web Audio API to capture microphone input
- Stream chunks every ~250ms to WebSocket
- Play suggestion audio via `setSinkId()` for earpiece routing (with fallback)

#### [NEW] `src/components/TranscriptLine.jsx`

- Individual transcript line with host avatar, name, text, timestamp
- Animation on new lines appearing

#### [NEW] `src/components/AudioVisualizer.jsx`

- Animated waveform/level meter showing mic input

#### [NEW] `src/components/SuggestionCard.jsx`

- Displays AI suggestion with playback controls

---

### 8. Shared Components

#### [NEW] `src/components/Button.jsx`
#### [NEW] `src/components/Input.jsx`
#### [NEW] `src/components/Toast.jsx`
#### [NEW] `src/components/Loader.jsx`
#### [NEW] `src/components/ProtectedRoute.jsx`

---

## Verification Plan

### Browser Testing

Since this is a frontend-only build (no backend server), verification focuses on:

1. **Dev server starts without errors**: Run `npm run dev` and verify the app loads at `http://localhost:5173`
2. **All routes render**: Navigate to `/login`, `/register`, `/dashboard`, and verify each page renders with correct UI
3. **Responsive design**: Resize browser to mobile/tablet widths and verify layouts adapt
4. **Visual quality**: Verify the design looks premium with proper colors, typography, animations, and glassmorphism effects
5. **Form interactions**: Test form validation, button states, and loading indicators on auth pages
6. **Session page layout**: Verify transcript panel, audio controls, and suggestion panel render correctly

### Manual Verification (User)

- Review overall aesthetic and provide feedback
- Test on actual devices if desired
