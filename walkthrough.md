# PodcastAI Assistant — Walkthrough

## What Was Built

A complete **React + Vite** frontend for the PodcastAI Assistant, a real-time audio processing app for two-person podcast sessions — built entirely from the [API contract](https://docs.google.com/document/d/1KYK9XyVx6hKEaWshayLgnDZNDukfhAOK/edit).

**Project location:** `/Users/shivaranjiniv/.gemini/antigravity/scratch/podcastai-frontend/`

---

## Pages

````carousel
### Login Page
Glassmorphism card with email/password form, branded logo, and gradient CTA button.

![Login Page](/Users/shivaranjiniv/.gemini/antigravity/brain/8be0b6f7-2355-4fcd-9808-6fb038c72ca7/login_page.png)
<!-- slide -->
### Register Page
Name/email/password form with validation, success state, and auto-redirect to login.

![Register Page](/Users/shivaranjiniv/.gemini/antigravity/brain/8be0b6f7-2355-4fcd-9808-6fb038c72ca7/register_page.png)
<!-- slide -->
### Dashboard — Create Session
Tab-based UI with session title, host names, language selector, and feature cards.

![Dashboard](/Users/shivaranjiniv/.gemini/antigravity/brain/8be0b6f7-2355-4fcd-9808-6fb038c72ca7/dashboard.png)
<!-- slide -->
### Dashboard — Join Session
Join code input with large monospace styling, plus feature cards for app capabilities.

![Join Session](/Users/shivaranjiniv/.gemini/antigravity/brain/8be0b6f7-2355-4fcd-9808-6fb038c72ca7/join_session.png)
<!-- slide -->
### Live Session
Two-panel layout: scrollable transcript panel + sidebar with audio controls, AI suggestion "HELP ME" button, and session info card.

![Session Page](/Users/shivaranjiniv/.gemini/antigravity/brain/8be0b6f7-2355-4fcd-9808-6fb038c72ca7/session_page.png)
````

---

## Architecture

| Layer | Files | Purpose |
|-------|-------|---------|
| **Services** | `auth.js`, `api.js`, `websocket.js` | In-memory JWT, API client with all endpoints, WebSocket client with auto-reconnect |
| **Pages** | `Login.jsx`, `Register.jsx`, `Dashboard.jsx`, `Session.jsx` | All app views |
| **Components** | `ProtectedRoute.jsx` | Auth guard for protected routes |
| **Routing** | `App.jsx` | React Router with `/login`, `/register`, `/dashboard`, `/session/:id` |
| **Design** | `index.css` | Full token system, glassmorphism, animations, responsive |

---

## API Contract Coverage

| Endpoint | Frontend Implementation |
|----------|------------------------|
| `POST /auth/register` | Register page form → `api.register()` |
| `POST /auth/login` | Login page form → `api.login()` → stores JWT in memory |
| `POST /sessions` | Dashboard "Create Session" → `api.createSession()` |
| `POST /sessions/join` | Dashboard "Join Session" → `api.joinSession()` |
| `WebSocket` connection | Session page → `PodcastWebSocket.connect()` with auth handshake |
| `audio_chunk` (WS) | Web Audio API capture → 250ms chunks → `ws.sendAudioChunk()` |
| `request_suggestion` (WS) | "HELP ME" button → `ws.requestSuggestion()` |
| `transcription_update` (WS) | Handled → real-time transcript with interim/final text |
| `suggestion_audio` (WS) | Handled → suggestion card with playback info |

---

## Verification

- ✅ Dev server starts cleanly (`npm run dev`, port 5173)
- ✅ All 4 pages render without errors
- ✅ Protected routes redirect to `/login` when unauthenticated
- ✅ Login form validation & error handling (shows "Failed to fetch" without backend)
- ✅ Dashboard tabs switch between Create/Join modes
- ✅ Session page displays transcript panel, audio controls, AI suggestions, and info card
- ✅ Responsive design verified

## Running the App

```bash
cd /Users/shivaranjiniv/.gemini/antigravity/scratch/podcastai-frontend
npm run dev
```

> [!NOTE]
> The app is currently running at **http://localhost:5173**. To fully test auth and real-time features, connect it to a backend server at `http://localhost:4000`.
