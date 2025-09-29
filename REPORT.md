# HandCricket — Gesture-Controlled Hand Cricket Game

## 1. Project Title
HandCricket — Gesture-Controlled Hand Cricket Game (Web + CV + Spring Boot)

## 2. Abstract
This project implements a gesture-controlled hand-cricket game where users play against an AI using webcam-based hand-gesture recognition. The system uses a Python computer-vision service for hand detection, a React frontend for UI/interaction, and a Java Spring Boot backend for persistence and leaderboard management (H2 database). Key features: real-time gesture capture, game-state streaming via Socket.IO, match history storage, and a leaderboard. Expected outcome: an interactive demo suitable for live presentation demonstrating gesture control, gameplay logic, and persistence.

## 3. Introduction

### Problem Statement
Typical demo games rely on keyboard/mouse input. This project demonstrates an alternative: a full game controlled by hand gestures with live CV, enabling a novel interactive experience and showcasing integration across CV, realtime messaging, frontend, and backend persistence.

### Objectives
- Build a real-time gesture-controlled hand-cricket game.
- Stream hand-tracking frames to a CV service and receive game state.
- Persist matches and present a leaderboard.
- Provide a clean, demonstrable UI for presentation.

### Scope
Included: webcam CV, game logic, frontend UI (React + Tailwind), backend REST API + H2 DB, match persistence and leaderboard.
Excluded: production-grade CV model training, user authentication, multi-player networking.

## 4. System Requirements

### Functional Requirements
- Real-time webcam capture and frame transmission to CV service.
- Receive game-state events (Socket.IO) and update UI overlays.
- Create player entries and save match history.
- Display and refresh leaderboard (top scores).
- Annotated-frame overlay for debugging/visualization.

### Non-Functional Requirements
- Responsiveness: ~10 FPS frame send; UI updates on state events.
- Usability: clear overlays and controls to start/refresh.
- Reliability: avoid duplicate history saves; resilient to transient network errors.
- Security: local-only demonstration; no auth; CORS restricted to dev origins.

### Hardware Requirements
- Webcam (built-in or USB).
- Recommended: 8 GB RAM, dual-core CPU or better for smooth demo.

### Software Requirements
- OS: Windows/macOS/Linux
- Programming Language: Java 17+ (backend), TypeScript/JavaScript (frontend), Python (CV service)
- Backend Framework: Spring Boot
- Frontend Technologies: React (Vite), TailwindCSS
- Database: H2 (file-mode for dev)
- Development Environment: VS Code or IntelliJ IDEA
- Build Tool: Maven (backend), npm/yarn + Vite (frontend)

## 5. System Design

### Architecture
Client (React) ⇄ Socket.IO ⇄ Python CV service (real-time frames, state events)

React frontend ⇄ REST API ⇄ Spring Boot backend ⇄ H2 DB

### Database Design
- `player` (id PK, name)
- `match_history` (id PK, player_id FK, player_score, ai_score, result, played_at)

### Module Design
- Frontend: `react-frontend/src/App.tsx` (UI, socket, frame send), components/ui
- CV Service: `python_cv_service/server.py` (Socket.IO server, CV inference)
- Backend: Spring Boot controllers and repositories (PlayerRepository, GameController)

### API Design
- POST `/api/game/player` — body `{ name }` → returns created player
- GET `/api/game/highscores` — returns top matches
- POST `/api/game/history` — body `{ playerId, playerScore, aiScore, result }` → persists match

## 6. Implementation Details

### Technologies Used
- Frontend: React + TypeScript, TailwindCSS, react-webcam, axios, socket.io-client, gsap
- CV: Python + Socket.IO
- Backend: Java 17+, Spring Boot, H2 DB, Maven

### Code Structure
- `react-frontend/` — front-end UI and socket handling
- `python_cv_service/` — CV server (frame receiver, emits state)
- `handcricket/` — Spring Boot backend (controllers, entities, SQL schema)

## 7. Results and Discussion

### Demonstration of Features
- Start backend, CV service, and frontend. Enter player name, play using gestures — GAME_OVER triggers a save to `/history` and leaderboard updates.

### Limitations
- CV model sensitivity to lighting and camera quality.
- No authentication, H2 file DB for dev only.
- Not production-ready for multi-user concurrency.

## 8. Conclusion
The project successfully demonstrates a complete gesture-controlled game with real-time CV, persistent backend, and an interactive frontend ready for a college demo.

## 9. Future Enhancements
- Improve CV robustness and calibration.
- Add authentication and user profiles.
- Add multiplayer and match replay.
- Migrate DB to PostgreSQL for production.
- Add automated tests and CI pipeline.

## 10. References
- React documentation — https://reactjs.org/
- Vite — https://vitejs.dev/
- Tailwind CSS — https://tailwindcss.com/
- Socket.IO — https://socket.io/
- Spring Boot — https://spring.io/projects/spring-boot
- H2 Database — https://www.h2database.com/

---

_Last updated: 2025-09-29_
