# Ascleon Studio LiveKit Voice Agent

Standalone Node.js/TypeScript worker that powers the Studio Panel's LiveKit WebRTC voice mentor (`agentName: "ascleon-studio-mentor"`).

## Setup

1. Add your LiveKit credentials to the repository root `.env.local` (or `packages/livekit-voice-agent/.env`):

```env
LIVEKIT_URL=wss://your-project.livekit.cloud
LIVEKIT_API_KEY=your_livekit_api_key
LIVEKIT_API_SECRET=your_livekit_api_secret
```

2. Install dependencies (if not already installed):

```powershell
npm --prefix packages/livekit-voice-agent install
```

3. Run the worker in development from the repository root:

```powershell
npm run voice:agent
```

4. Start the Next.js app (`npm run dev`). Studio Panel Live Voice automatically connects through LiveKit WebRTC when `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` are configured, and falls back to the upgraded Direct Gemini Live WebSocket when they are absent.
