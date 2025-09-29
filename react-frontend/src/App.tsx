import React, { useEffect, useRef, useState } from 'react';
import Webcam from 'react-webcam';
import { io, Socket } from 'socket.io-client';
import axios from 'axios';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import gsap from 'gsap';

// Disable verbose GSAP warnings for null targets (we guard refs manually)
gsap.config({ nullTargetWarn: false });

const PYTHON_CV_URL = "http://localhost:5000";
const SPRING_API_URL = "http://localhost:8080/api/game";

interface GameState {
  current_state?: string;
  player_score?: number;
  ai_score?: number;
  player_runs_this_inning?: number;
  ai_runs_this_inning?: number;
  last_player_choice?: number;
  last_ai_choice?: number;
  status_message?: string;
  last_event_message?: string;
  instruction_message?: string;
  timer_remaining?: number;
  timer_duration?: number;
  current_innings?: number;
  target_score?: number;
  toss_player_call?: string;
  toss_coin_result?: string;
  toss_winner?: string;
  ai_toss_choice?: number;
  winner?: string;
  break_summary?: string;
}

interface Player {
    id: number;
    name: string;
}

interface HighScoreRow {
    id: number;
    playerName: string;
    playerScore: number;
    aiScore: number;
    result: string;
    playedAt: string;
}

function App() {
    // Dev debug: confirm React has mounted
    useEffect(() => {
        console.log('[DEV] App mounted');
    }, []);
    const webcamRef = useRef<Webcam>(null);
    const [gameState, setGameState] = useState<GameState>({});
    const [socket, setSocket] = useState<Socket | null>(null);
    const [player, setPlayer] = useState<Player | null>(null);
    const [playerName, setPlayerName] = useState("");
    const [screen, setScreen] = useState<'home' | 'game'>('home');
    const [highScores, setHighScores] = useState<HighScoreRow[]>([]);
    const [highScoresLoading, setHighScoresLoading] = useState(false);
    const [annotatedFrame, setAnnotatedFrame] = useState<string | null>(null);
    const [gameResultSaved, setGameResultSaved] = useState<boolean>(false);

    // Use refs to track current state in Socket.IO callbacks
    const playerRef = useRef<Player | null>(null);
    const gameResultSavedRef = useRef<boolean>(false);

    const overlayTitleRef = useRef<HTMLHeadingElement>(null);
    const overlaySubtitleRef = useRef<HTMLHeadingElement>(null);

    // --- Connect to Python CV Service ---
    useEffect(() => {
        const newSocket = io(PYTHON_CV_URL);
        setSocket(newSocket);
        
        // Set up state change listener immediately when socket connects
        newSocket.on('state_change', (data: GameState) => {
            // Only log important state changes
            if (data.current_state === 'GAME_OVER' || data.current_state === 'TOSS' || data.current_state === 'WAITING_FOR_GAME') {
                console.log("🎮 Important game state change:", data.current_state);
                if (data.current_state === 'GAME_OVER') {
                    console.log("📊 Final Scores - Player:", data.player_score, "AI:", data.ai_score);
                    
                    // Use refs to get current state values (avoid stale closure)
                    const currentPlayer = playerRef.current;
                    const currentSavedFlag = gameResultSavedRef.current;
                    
                    console.log("🔍 Debug save conditions:");
                    console.log("  - Player exists:", !!currentPlayer);
                    console.log("  - Player object:", currentPlayer);
                    console.log("  - Game result saved flag:", currentSavedFlag);
                    console.log("  - Raw player_score:", data.player_score);
                    console.log("  - Raw ai_score:", data.ai_score);
                    console.log("  - player_runs_this_inning:", data.player_runs_this_inning);
                    console.log("  - ai_runs_this_inning:", data.ai_runs_this_inning);
                    
                    // Try to save regardless of the flag first to test
                    if (currentPlayer && !currentSavedFlag) {
                        console.log("🎮 Game over detected! Saving match result...");
                        // Use the same logic as display: final score is player_score || player_runs_this_inning
                        const finalPlayerScore = data.player_score || data.player_runs_this_inning || 0;
                        const finalAiScore = data.ai_score || data.ai_runs_this_inning || 0;
                        console.log("📊 Final scores to save - Player:", finalPlayerScore, "AI:", finalAiScore);
                        saveMatchResult(finalPlayerScore, finalAiScore, currentPlayer);
                    } else if (currentSavedFlag) {
                        console.log("⏭️ Game result already saved, skipping duplicate save");
                    } else {
                        console.log("❌ Cannot save - missing player");
                    }
                }
            }
            
            // Reset the saved flag when starting a new game
            if (data.current_state === 'TOSS' || data.current_state === 'WAITING_FOR_GAME') {
                console.log("� Resetting game result saved flag");
                setGameResultSaved(false);
            }
            
            setGameState(data);
        });
        
        // Set up annotated frame listener for hand tracking visualization
        newSocket.on('annotated_frame', (frameData: string) => {
            setAnnotatedFrame(frameData);
        });
        
        return () => {
            newSocket.close();
        };
    }, []);

    // --- Frame Sending ---
    useEffect(() => {
        if (!socket || screen !== 'game' || !player) return;
        
        const interval = setInterval(() => {
            if (webcamRef.current) {
                const imageSrc = webcamRef.current.getScreenshot();
                if (imageSrc) {
                    socket.emit('frame', imageSrc);
                }
            }
        }, 100); // Aggressive: 100ms for near real-time (10 FPS)

        return () => {
            clearInterval(interval);
        };
    }, [socket, player, screen]);

    // --- GSAP Animations ---
    useEffect(() => {
        const titleEl = overlayTitleRef.current;
        const subtitleEl = overlaySubtitleRef.current;
        if (!(titleEl || subtitleEl)) return;
        // Use a gsap context to scope animations and ensure cleanup
        const ctx = gsap.context(() => {
            let tl: gsap.core.Timeline | null = null;
            if (gameState.current_state === 'START_SCREEN' || 
                gameState.current_state === 'GAME_OVER' || 
                gameState.current_state === 'INNING_BREAK' ||
                gameState.current_state === 'TOSS_CALL' ||
                gameState.current_state === 'TOSS_PLAYER_CHOICE' ||
                gameState.current_state === 'TOSS_RESULT' ||
                gameState.current_state === 'BALL_COOLDOWN') {
                tl = gsap.timeline();
                if (titleEl) tl.fromTo(titleEl, { y: -50, opacity: 0 }, { y: 0, opacity: 1, duration: 0.5, ease: 'power2.out' });
                if (subtitleEl) tl.fromTo(subtitleEl, { y: 50, opacity: 0 }, { y: 0, opacity: 1, duration: 0.5, ease: 'power2.out', delay: 0.2 });
            }

            // cleanup timeline when context reverts
            return () => {
                if (tl) tl.kill();
            };
        });

        return () => {
            ctx.revert();
        };
    }, [gameState.current_state]);

    // Debug: Track player state changes
    useEffect(() => {
        console.log("👤 Player state changed:", player);
        playerRef.current = player; // Sync ref with state
    }, [player]);

    // Sync gameResultSaved with ref
    useEffect(() => {
        gameResultSavedRef.current = gameResultSaved;
    }, [gameResultSaved]);

    // --- API Calls ---
    const handlePlayerCreate = async () => {
        if (playerName.trim() === "") return;
        console.log("👤 Registering player:", playerName);
        try {
            const response = await axios.post(`${SPRING_API_URL}/player`, { name: playerName });
            console.log("✅ Player registered successfully:", response.data);
            setPlayer(response.data);
            console.log("👤 Player object set in state:", response.data);
            setScreen('game');
            
            // Load leaderboard when entering game
            try {
                const scoresResponse = await axios.get<HighScoreRow[]>(`${SPRING_API_URL}/highscores`);
                console.log("📊 Initial leaderboard loaded:", scoresResponse.data);
                setHighScores(scoresResponse.data);
            } catch (error) {
                console.error("Could not load leaderboard:", error);
                setHighScores([]);
            }
        } catch (err) {
            // Improved error logging for debugging 500 responses
            const error = err as any;
            console.error("Failed to create player", error);
            let details = "Unknown error";
            if (error.response) {
                // Server responded with a status code out of 2xx
                details = `Status: ${error.response.status} - ${JSON.stringify(error.response.data)}`;
            } else if (error.request) {
                // Request was made but no response
                details = `No response received. Request: ${error.request}`;
            } else {
                details = error.message;
            }
            // show a user-visible error for quick feedback
            alert(`Could not create player:\n${details}`);
        }
    };
    
    const saveMatchResult = async (playerScore: number, aiScore: number, playerOverride?: Player) => {
        const playerToUse = playerOverride || player;
        if (!playerToUse) return;
        console.log("💾 Saving match result:", { playerScore, aiScore, playerId: playerToUse.id });
        try {
            await axios.post(`${SPRING_API_URL}/history`, {
                playerId: playerToUse.id, 
                playerScore,
                aiScore,
                result: playerScore > aiScore ? "WIN" : "LOSS"
            });
            console.log("✅ Match history saved!");
            setGameResultSaved(true); // Mark as saved to prevent duplicates
            
            // Refresh leaderboard after saving match
            console.log("🔄 Auto-refreshing leaderboard after game...");
            try {
                const response = await axios.get<HighScoreRow[]>(`${SPRING_API_URL}/highscores`);
                console.log("📊 Updated leaderboard:", response.data);
                setHighScores(response.data);
            } catch (error) {
                console.error("❌ Could not refresh leaderboard:", error);
            }
        } catch (error) {
            console.error("❌ Could not save match history:", error);
        }
    };

    const renderOverlay = () => {
        let title = "";
        let subtitle: string | React.ReactNode = "";

        switch (gameState.current_state) {
            case 'START_SCREEN':
                title = "HAND CRICKET";
                subtitle = gameState.instruction_message || "Show 5 to Start";
                break;
            case 'TOSS_CALL':
                title = "TOSS TIME";
                subtitle = (
                    <div className="space-y-2">
                        <div>{gameState.instruction_message || "Call the toss!"}</div>
                        <div className="text-2xl">Show 1 for ODD, 2 for EVEN</div>
                    </div>
                );
                break;
            case 'TOSS_PLAYER_CHOICE':
                title = `TOSS - ${gameState.toss_player_call || 'CALLED'}`;
                subtitle = (
                    <div className="space-y-2">
                        <div>{gameState.instruction_message || "Show your toss number"}</div>
                        <div className="text-2xl">Pick any number 1-10</div>
                    </div>
                );
                break;
            case 'TOSS_RESULT':
                const tossInfo = gameState.ai_toss_choice ? 
                    `You: ${gameState.last_player_choice}, AI: ${gameState.ai_toss_choice}` : '';
                title = gameState.toss_winner === 'PLAYER' ? "YOU WON TOSS!" : "AI WON TOSS";
                subtitle = (
                    <div className="space-y-2">
                        <div className="text-lg">{tossInfo}</div>
                        <div className="text-lg">Result: {gameState.toss_coin_result}</div>
                        {gameState.toss_winner === 'PLAYER' && (
                            <div className="text-2xl mt-4">Show 1 to BAT, 2 to BOWL</div>
                        )}
                    </div>
                );
                break;
            case 'BALL_COOLDOWN':
                title = "NEXT BALL";
                const timer = gameState.timer_remaining ? Math.ceil(gameState.timer_remaining) : 3;
                subtitle = (
                    <div className="space-y-2">
                        <div className="text-6xl font-mono">{timer}</div>
                        <div>{gameState.instruction_message || "Get ready..."}</div>
                    </div>
                );
                break;
            case 'INNING_BREAK':
                title = "INNINGS BREAK";
                const breakTimer = gameState.timer_remaining ? Math.ceil(gameState.timer_remaining) : 5;
                subtitle = (
                    <div className="space-y-2">
                        <div className="text-6xl font-mono">{breakTimer}</div>
                        <div>{gameState.break_summary || "Innings changing..."}</div>
                        <div className="text-lg">{gameState.instruction_message}</div>
                    </div>
                );
                break;
            case 'GAME_OVER':
                title = "GAME OVER";
                const winner = gameState.winner === 'PLAYER' ? "YOU WON!" : "AI WON!";
                subtitle = (
                    <div className="space-y-2">
                        <div className="text-4xl">{winner}</div>
                        <div className="text-lg">{gameState.break_summary}</div>
                        <div className="text-xl mt-4">Show 5 to Play Again</div>
                    </div>
                );
                break;
            default:
                return null;
        }
        
        return (
            <div className="absolute inset-0 bg-black/70 flex flex-col justify-center items-center text-center z-10">
                <h1 ref={overlayTitleRef} className="text-7xl font-bold text-yellow-400 drop-shadow-lg">{title}</h1>
                <h2 ref={overlaySubtitleRef} className="text-4xl mt-4 text-white">{subtitle}</h2>
            </div>
        );
    };

    useEffect(() => {
        const fetchHighScores = async () => {
            setHighScoresLoading(true);
            try {
                const response = await axios.get<HighScoreRow[]>(`${SPRING_API_URL}/highscores`);
                setHighScores(response.data);
            } catch (error) {
                console.error('Failed to fetch high scores', error);
                setHighScores([]);
            } finally {
                setHighScoresLoading(false);
            }
        };

        if (screen === 'home') {
            fetchHighScores();
        }
    }, [screen]);

    if (screen === 'home') {
        return (
            <main className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 text-white">
                <div className="mx-auto flex min-h-screen max-w-6xl flex-col justify-center px-4 py-16">
                    <div className="grid gap-10 lg:grid-cols-2">
                        <Card className="bg-gradient-to-br from-indigo-500/20 via-purple-500/20 to-fuchsia-500/20 border border-indigo-500/30 shadow-[0_0_40px_-10px_rgba(99,102,241,0.6)] backdrop-blur">
                            <CardHeader className="space-y-2">
                                <p className="text-sm uppercase tracking-[0.35em] text-indigo-300">Hand Cricket</p>
                                <CardTitle className="text-4xl font-bold text-white">Ready to play?</CardTitle>
                                <p className="text-slate-200/80">Enter a stylish player name and take on the AI using only your hand gestures.</p>
                            </CardHeader>
                            <CardContent>
                                <div className="space-y-4">
                                    <Label htmlFor="player-name" className="text-slate-100">Player Name</Label>
                                    <Input
                                        id="player-name"
                                        value={playerName}
                                        onChange={(e) => setPlayerName(e.target.value)}
                                        onKeyDown={(e) => { if (e.key === 'Enter') handlePlayerCreate(); }}
                                        placeholder="e.g. SpinMaster, SmashWizard"
                                        className="border-indigo-400/60 bg-slate-900/70 text-white placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-indigo-400"
                                    />
                                    <Button
                                        size="lg"
                                        className="w-full bg-gradient-to-r from-indigo-500 via-purple-500 to-rose-500 text-white shadow-lg shadow-indigo-500/30 transition hover:scale-[1.02] hover:shadow-indigo-500/50"
                                        onClick={handlePlayerCreate}
                                        disabled={!playerName.trim()}
                                    >
                                        Play Game
                                    </Button>
                                    <p className="text-sm text-indigo-200/80">
                                        Tip: You control everything with gestures. Start with a high five to jump into the toss!
                                    </p>
                                </div>
                            </CardContent>
                        </Card>
                        <Card className="border border-slate-700/50 bg-slate-900/60 backdrop-blur">
                            <CardHeader>
                                <CardTitle className="text-2xl text-slate-100 flex items-center gap-2">
                                    🏆 Recent High Scores
                                    <Button 
                                        size="sm" 
                                        variant="outline" 
                                        className="ml-auto text-xs border-slate-600 text-slate-400 hover:text-slate-200"
                                        onClick={() => {
                                            const fetchHighScores = async () => {
                                                setHighScoresLoading(true);
                                                try {
                                                    const response = await axios.get<HighScoreRow[]>(`${SPRING_API_URL}/highscores`);
                                                    setHighScores(response.data);
                                                } catch (error) {
                                                    console.error('Failed to fetch high scores', error);
                                                    setHighScores([]);
                                                } finally {
                                                    setHighScoresLoading(false);
                                                }
                                            };
                                            fetchHighScores();
                                        }}
                                    >
                                        Refresh
                                    </Button>
                                </CardTitle>
                                <p className="text-sm text-slate-400">Stay sharp—these are the runs to beat.</p>
                            </CardHeader>
                            <CardContent>
                                <div className="max-h-[420px] overflow-y-auto rounded-xl border border-slate-800/60 bg-slate-950/60">
                                    <table className="min-w-full divide-y divide-slate-800 text-sm">
                                        <thead className="bg-slate-900/80 text-slate-300">
                                            <tr>
                                                <th className="px-4 py-3 text-left font-semibold">Player</th>
                                                <th className="px-4 py-3 text-left font-semibold">Score</th>
                                                <th className="px-4 py-3 text-left font-semibold">AI</th>
                                                <th className="px-4 py-3 text-left font-semibold">Result</th>
                                                <th className="px-4 py-3 text-left font-semibold">Played</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-800/70 text-slate-200">
                                            {highScoresLoading ? (
                                                <tr>
                                                    <td colSpan={5} className="px-4 py-8 text-center text-slate-400">Loading high scores…</td>
                                                </tr>
                                            ) : highScores.length ? (
                                                highScores.map((row) => (
                                                    <tr key={row.id} className="hover:bg-indigo-500/10">
                                                        <td className="px-4 py-3 font-medium text-white">{row.playerName}</td>
                                                        <td className="px-4 py-3">{row.playerScore}</td>
                                                        <td className="px-4 py-3">{row.aiScore}</td>
                                                        <td className="px-4 py-3">
                                                            <span className={row.result === 'WIN' ? 'text-emerald-400' : 'text-rose-400'}>
                                                                {row.result}
                                                            </span>
                                                        </td>
                                                        <td className="px-4 py-3 text-slate-400">{new Date(row.playedAt).toLocaleString()}</td>
                                                    </tr>
                                                ))
                                            ) : (
                                                <tr>
                                                    <td colSpan={5} className="px-4 py-8 text-center text-slate-400">No games recorded yet. Be the first to set the bar!</td>
                                                </tr>
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </CardContent>
                        </Card>
                    </div>
                </div>
            </main>
        );
    }
    
    return (
        <main className="flex flex-col items-center justify-center min-h-screen p-4 md:p-12 bg-background">
            <Card className="w-full max-w-4xl bg-slate-800/50 border-slate-700 backdrop-blur-sm">
                <CardHeader>
                    <CardTitle className="text-center text-3xl font-bold text-yellow-400">HAND CRICKET</CardTitle>
                </CardHeader>
                <CardContent>
                    <div className="relative aspect-video rounded-lg overflow-hidden border-2 border-slate-700 bg-black/30">
                        <Webcam
                            audio={false}
                            ref={webcamRef}
                            screenshotFormat="image/jpeg"
                            screenshotQuality={0.7}  // Reduced quality for speed
                            className="w-full h-full object-cover"
                            mirrored={false}
                            width={640}  // Fixed resolution for consistency
                            height={480}
                        />
                        {/* Hand tracking overlay */}
                        {annotatedFrame && (
                            <img
                                src={annotatedFrame}
                                alt="Hand Tracking"
                                className="absolute top-0 left-0 w-full h-full object-cover"
                            />
                        )}
                        {renderOverlay()}
                    </div>
                    <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4 text-center">
                        <Card className="bg-slate-900/80 border-slate-700">
                            <CardHeader><CardTitle>YOUR SCORE</CardTitle></CardHeader>
                            <CardContent className="text-2xl font-bold">
                                {gameState.player_score === 0 ? (gameState.player_runs_this_inning ?? 0) : (gameState.player_score ?? 0)}
                            </CardContent>
                        </Card>
                        <Card className="bg-slate-900/80 border-slate-700">
                            <CardHeader><CardTitle>STATUS</CardTitle></CardHeader>
                            <CardContent className="text-lg font-semibold text-yellow-400">
                                <div>{gameState.status_message || 'Ready to play!'}</div>
                                {gameState.instruction_message && (
                                    <div className="text-sm text-slate-300 mt-2">{gameState.instruction_message}</div>
                                )}
                                {gameState.last_event_message && (
                                    <div className="text-sm text-green-400 mt-1">{gameState.last_event_message}</div>
                                )}
                            </CardContent>
                        </Card>
                        <Card className="bg-slate-900/80 border-slate-700">
                            <CardHeader><CardTitle>AI SCORE</CardTitle></CardHeader>
                            <CardContent className="text-2xl font-bold">
                                {gameState.ai_score === 0 ? (gameState.ai_runs_this_inning ?? 0) : (gameState.ai_score ?? 0)}
                            </CardContent>
                        </Card>
                    </div>
                    {/* Timer and Game Info Bar */}
                    {(gameState.timer_remaining && gameState.timer_remaining > 0) && (
                        <div className="mt-4 p-3 bg-orange-500/20 border border-orange-500/40 rounded-lg text-center">
                            <div className="text-lg font-semibold text-orange-300">
                                Timer: {Math.ceil(gameState.timer_remaining)}s
                            </div>
                        </div>
                    )}
                    {/* Last Choices Display */}
                    {(gameState.last_player_choice && gameState.last_player_choice !== -1 && 
                      gameState.last_ai_choice && gameState.last_ai_choice !== -1) && (
                        <div className="mt-4 p-3 bg-blue-500/20 border border-blue-500/40 rounded-lg">
                            <div className="grid grid-cols-2 gap-4 text-center">
                                <div>
                                    <div className="text-sm text-blue-300">Your Choice</div>
                                    <div className="text-2xl font-bold">{gameState.last_player_choice}</div>
                                </div>
                                <div>
                                    <div className="text-sm text-blue-300">AI Choice</div>
                                    <div className="text-2xl font-bold">{gameState.last_ai_choice}</div>
                                </div>
                            </div>
                        </div>
                    )}
                    {/* Innings Info */}
                    {gameState.current_innings && (
                        <div className="mt-4 p-2 bg-purple-500/20 border border-purple-500/40 rounded-lg text-center">
                            <div className="text-sm text-purple-300">
                                Innings {gameState.current_innings}/2
                                {gameState.target_score && ` • Target: ${gameState.target_score}`}
                            </div>
                        </div>
                    )}
                    {/* Leaderboard in Game */}
                    <Card className="mt-4 bg-slate-900/60 border-slate-600">
                        <CardHeader>
                            <CardTitle className="text-lg text-slate-100 flex items-center gap-2">
                                🏆 Leaderboard
                                <Button 
                                    size="sm" 
                                    variant="outline" 
                                    className="ml-auto text-xs border-slate-600 text-slate-400 hover:text-slate-200"
                                    onClick={() => {
                                        const fetchHighScores = async () => {
                                            console.log("🔄 Refreshing leaderboard...");
                                            setHighScoresLoading(true);
                                            try {
                                                const response = await axios.get<HighScoreRow[]>(`${SPRING_API_URL}/highscores`);
                                                console.log("📊 Leaderboard data:", response.data);
                                                setHighScores(response.data);
                                            } catch (error) {
                                                console.error("❌ Error fetching high scores:", error);
                                                setHighScores([]);
                                            } finally {
                                                setHighScoresLoading(false);
                                            }
                                        };
                                        fetchHighScores();
                                    }}
                                >
                                    Refresh
                                </Button>
                            </CardTitle>
                        </CardHeader>
                        <CardContent>
                            <div className="max-h-48 overflow-y-auto">
                                {highScoresLoading ? (
                                    <div className="text-center text-slate-400 py-4">Loading...</div>
                                ) : highScores.length ? (
                                    <div className="space-y-2">
                                        {highScores.slice(0, 5).map((row, index) => (
                                            <div key={row.id} className="flex justify-between items-center p-2 bg-slate-800/40 rounded text-sm">
                                                <div className="flex items-center gap-2">
                                                    <span className="text-amber-400 font-bold w-4">#{index + 1}</span>
                                                    <span className="text-slate-200">{row.playerName}</span>
                                                </div>
                                                <div className="flex items-center gap-3 text-xs">
                                                    <span className="text-green-400">{row.playerScore}</span>
                                                    <span className="text-slate-500">vs</span>
                                                    <span className="text-red-400">{row.aiScore}</span>
                                                    <span className={row.result === 'WIN' ? 'text-emerald-400' : 'text-rose-400'}>
                                                        {row.result}
                                                    </span>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <div className="text-center text-slate-400 py-4">No scores yet!</div>
                                )}
                            </div>
                        </CardContent>
                    </Card>
                </CardContent>
            </Card>
        </main>
    );
}

export default App;