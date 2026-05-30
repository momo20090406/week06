"use client";

import { useEffect, useRef, useState } from "react";

type GameState = "MENU" | "PLAYING" | "GAMEOVER";
type SkillType = "damage" | "spread" | "rapid" | "laser";

interface ScoreEntry {
  name: string;
  score: number;
}

export default function GamePage() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [gameState, setGameState] = useState<GameState>("MENU");
  const [score, setScore] = useState(0);
  const [leaderboard, setLeaderboard] = useState<ScoreEntry[]>([]);
  const [playerName, setPlayerName] = useState("");
  const [inputScore, setInputScore] = useState(0);
  const [windowSize, setWindowSize] = useState({ width: 800, height: 600 });

  useEffect(() => {
    const handleResize = () => {
      setWindowSize({ width: window.innerWidth, height: window.innerHeight });
    };
    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const fetchLeaderboard = async () => {
    try {
      const res = await fetch("/api/scores");
      const data = await res.json();
      if (data.success) setLeaderboard(data.data);
    } catch (error) {
      console.error("Failed to fetch leaderboard", error);
    }
  };

  useEffect(() => { fetchLeaderboard(); }, []);

  useEffect(() => {
    if (gameState === "GAMEOVER") setInputScore(score);
  }, [gameState, score]);

  const submitScore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!playerName.trim()) return alert("請輸入名稱");
    try {
      const res = await fetch("/api/scores", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: playerName, score: inputScore }),
      });
      const data = await res.json();
      if (data.success) {
        fetchLeaderboard();
        setGameState("MENU");
        setPlayerName("");
      }
    } catch (error) {
      console.error("Failed to submit score", error);
    }
  };

  useEffect(() => {
    if (gameState !== "PLAYING") return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animationFrameId: number;

    // ── 玩家 ──
    const player = {
      x: canvas.width / 2,
      y: canvas.height - 80,
      width: 30,
      height: 40,
      hitboxRadius: 4,
      hp: 100,
      maxHp: 100,
      shootCooldown: 0,
      // 技能堆疊
      damageLevel: 1,     // 傷害倍率
      spreadLevel: 0,     // 散彈排數 (0=單發, 1=3發, 2=5發)
      rapidLevel: 0,      // 射速 (0=冷卻12, 1=8, 2=4)
      laserActive: false, // 雷射模式開啟
      laserTimer: 0,
    };

    // ── 子彈 ──
    const playerBullets: {
      x: number; y: number; vx: number; vy: number;
      width: number; height: number; speed: number; damage: number;
    }[] = [];
    const enemyBullets: {
      x: number; y: number; vx: number; vy: number; radius: number; color: string;
    }[] = [];

    // ── 敵人 ──
    const enemies: {
      x: number; y: number; width: number; height: number;
      hp: number; maxHp: number; isReward?: boolean; pattern: string;
      timer: number; vx: number; vy: number;
    }[] = [];

    // ── 道具掉落 ──
    type PowerUp = { x: number; y: number; skill: SkillType; timer: number };
    const powerUps: PowerUp[] = [];

    // ── 技能展示 ──
    type SkillNotice = { text: string; timer: number; color: string };
    const skillNotices: SkillNotice[] = [];

    const SKILL_ICONS: Record<SkillType, string> = {
      damage: "⚔️",
      spread: "💥",
      rapid:  "⚡",
      laser:  "🔴",
    };
    const SKILL_COLORS: Record<SkillType, string> = {
      damage: "#ff9900",
      spread: "#ff33cc",
      rapid:  "#33ffcc",
      laser:  "#ff3333",
    };
    const SKILL_LABELS: Record<SkillType, string> = {
      damage: "傷害強化！",
      spread: "散彈擴散！",
      rapid:  "射速提升！",
      laser:  "雷射模式！",
    };

    let currentScore = 0;
    let frames = 0;

    // ── 輸入 ──
    const keys: { [key: string]: boolean } = {};
    let isMouseDown = false;

    const handleKeyDown = (e: KeyboardEvent) => { keys[e.code] = true; };
    const handleKeyUp = (e: KeyboardEvent) => { keys[e.code] = false; };
    const handleMouseMove = (e: MouseEvent) => {
      player.x = Math.max(0, Math.min(canvas.width, e.clientX));
      player.y = Math.max(0, Math.min(canvas.height, e.clientY));
    };
    const handleMouseDown = () => { isMouseDown = true; };
    const handleMouseUp = () => { isMouseDown = false; };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mousedown", handleMouseDown);
    window.addEventListener("mouseup", handleMouseUp);

    // ── 輔助函式 ──
    const shootEnemyBullet = (x: number, y: number, angle: number, speed: number, radius: number, color: string) => {
      enemyBullets.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, radius, color });
    };

    const applySkill = (skill: SkillType) => {
      if (skill === "damage") player.damageLevel = Math.min(player.damageLevel + 1, 5);
      if (skill === "spread") player.spreadLevel = Math.min(player.spreadLevel + 1, 2);
      if (skill === "rapid")  player.rapidLevel  = Math.min(player.rapidLevel + 1, 2);
      if (skill === "laser") {
        player.laserActive = true;
        player.laserTimer = 300; // 5秒
      }
      skillNotices.push({ text: SKILL_LABELS[skill], timer: 120, color: SKILL_COLORS[skill] });
    };

    const firePlayerBullets = () => {
      const baseDmg = 10 * player.damageLevel;
      const spread = player.spreadLevel;
      const angles = spread === 0 ? [0] : spread === 1 ? [-0.15, 0, 0.15] : [-0.3, -0.15, 0, 0.15, 0.3];
      for (const offset of angles) {
        playerBullets.push({
          x: player.x,
          y: player.y - player.height / 2,
          vx: Math.sin(offset) * 15,
          vy: -15,
          width: 5,
          height: 18,
          speed: 15,
          damage: baseDmg,
        });
      }
    };

    const dropPowerUp = (x: number, y: number) => {
      if (Math.random() > 0.35) return; // 35% 機率掉落
      const skills: SkillType[] = ["damage", "spread", "rapid", "laser"];
      const skill = skills[Math.floor(Math.random() * skills.length)];
      powerUps.push({ x, y, skill, timer: 300 });
    };

    const spawnWave = () => {
      const isRewardWave = Math.random() < 0.1;
      const patternTypes = ["aim", "aim", "circle", "spiral"]; // aim 機率更高
      const wavePattern = patternTypes[Math.floor(Math.random() * patternTypes.length)];
      // 初始密度大幅提升
      const count = 6 + Math.floor(Math.random() * 4);
      for (let i = 0; i < count; i++) {
        enemies.push({
          x: (canvas.width / (count + 1)) * (i + 1),
          y: -30 - Math.random() * 40,
          width: 32, height: 32,
          hp: 200, maxHp: 200,
          isReward: isRewardWave && i === Math.floor(count / 2),
          pattern: wavePattern,
          timer: Math.floor(Math.random() * 60), // 錯開 timer 避免同步
          vx: 0, vy: 2,
        });
      }
    };

    // ── 主更新迴圈 ──
    const update = () => {
      if (gameState !== "PLAYING") return;
      frames++;

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // ─ 背景（深空感）─
      ctx.fillStyle = "#080818";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // ─ 雷射倒數更新 ─
      if (player.laserActive) {
        player.laserTimer--;
        if (player.laserTimer <= 0) player.laserActive = false;
      }

      // ─ 發射 ─
      const cooldownMax = player.rapidLevel === 0 ? 10 : player.rapidLevel === 1 ? 6 : 3;
      if (player.shootCooldown > 0) player.shootCooldown--;

      if ((keys["Space"] || isMouseDown) && player.shootCooldown <= 0) {
        if (player.laserActive) {
          // 雷射：貫穿一整條射線
          ctx.strokeStyle = "rgba(255, 50, 50, 0.9)";
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.moveTo(player.x, player.y);
          ctx.lineTo(player.x, 0);
          ctx.stroke();
          // 雷射傷害判定
          for (let i = enemies.length - 1; i >= 0; i--) {
            const e = enemies[i];
            if (Math.abs(e.x - player.x) < e.width / 2 + 3) {
              e.hp -= 4 * player.damageLevel;
            }
          }
          player.shootCooldown = 2;
        } else {
          firePlayerBullets();
          player.shootCooldown = cooldownMax;
        }
      }

      // ─ 畫玩家子彈 ─
      for (let i = playerBullets.length - 1; i >= 0; i--) {
        const b = playerBullets[i];
        b.x += b.vx;
        b.y += b.vy;
        // 子彈發光效果
        const grd = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.height);
        grd.addColorStop(0, "#ffffff");
        grd.addColorStop(1, "#ffcc00");
        ctx.fillStyle = grd;
        ctx.fillRect(b.x - b.width / 2, b.y, b.width, b.height);
        if (b.y < 0) playerBullets.splice(i, 1);
      }

      // ─ 畫玩家機體 ─
      ctx.font = "32px Arial";
      ctx.textBaseline = "middle";
      ctx.textAlign = "center";
      ctx.fillText("🚀", player.x, player.y);

      // ─ 判定點 ─
      ctx.fillStyle = "red";
      ctx.beginPath();
      ctx.arc(player.x, player.y, player.hitboxRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "white";
      ctx.lineWidth = 1;
      ctx.stroke();

      // ─ 生成敵人 ─
      if (frames % 90 === 0) spawnWave(); // 比之前更頻繁

      // ─ 更新敵人 ─
      for (let i = enemies.length - 1; i >= 0; i--) {
        const enemy = enemies[i];
        enemy.timer++;
        const stopY = canvas.height * 0.22;
        if (enemy.y < stopY) {
          enemy.y += enemy.vy;
        } else {
          enemy.x += Math.sin(enemy.timer * 0.022) * 2.5;
        }

        // 彈幕（初始頻率提升：間隔縮短）
        if (enemy.y >= stopY / 2) {
          if (enemy.pattern === "aim" && enemy.timer % 45 === 0) {
            const angle = Math.atan2(player.y - enemy.y, player.x - enemy.x);
            shootEnemyBullet(enemy.x, enemy.y, angle, 5, 5, "#ff3366");
            // 連射3發
            if (enemy.timer % 90 === 0) {
              setTimeout(() => shootEnemyBullet(enemy.x, enemy.y, angle + 0.1, 5, 4, "#ff6699"), 80);
              setTimeout(() => shootEnemyBullet(enemy.x, enemy.y, angle - 0.1, 5, 4, "#ff6699"), 160);
            }
          } else if (enemy.pattern === "circle" && enemy.timer % 70 === 0) {
            for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
              shootEnemyBullet(enemy.x, enemy.y, a, 3.5, 4, "#33ccff");
            }
          } else if (enemy.pattern === "spiral" && enemy.timer % 4 === 0) {
            const angle = enemy.timer * 0.12;
            shootEnemyBullet(enemy.x, enemy.y, angle, 4, 4, "#cc33ff");
            shootEnemyBullet(enemy.x, enemy.y, angle + Math.PI, 4, 4, "#cc33ff");
          }
        }

        // 畫敵人 + 血條
        ctx.font = "32px Arial";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(enemy.isReward ? "🛸" : "👾", enemy.x, enemy.y);
        // 血條
        const hpRatio = enemy.hp / enemy.maxHp;
        ctx.fillStyle = "#333";
        ctx.fillRect(enemy.x - 18, enemy.y + 20, 36, 4);
        ctx.fillStyle = hpRatio > 0.5 ? "#00ff88" : hpRatio > 0.25 ? "#ffcc00" : "#ff3333";
        ctx.fillRect(enemy.x - 18, enemy.y + 20, 36 * hpRatio, 4);

        // 玩家子彈打中敵人
        for (let j = playerBullets.length - 1; j >= 0; j--) {
          const b = playerBullets[j];
          if (
            b.x < enemy.x + enemy.width / 2 &&
            b.x > enemy.x - enemy.width / 2 &&
            b.y < enemy.y + enemy.height / 2 &&
            b.y > enemy.y - enemy.height / 2
          ) {
            enemy.hp -= b.damage;
            playerBullets.splice(j, 1);
          }
        }

        // 敵人死亡
        if (enemy.hp <= 0) {
          const points = enemy.isReward ? 100000000 : 500;
          currentScore += points;
          setScore(currentScore);
          dropPowerUp(enemy.x, enemy.y);
          enemies.splice(i, 1);
        }
      }

      // ─ 更新道具 ─
      for (let i = powerUps.length - 1; i >= 0; i--) {
        const p = powerUps[i];
        p.y += 1.5; // 緩慢下落
        p.timer--;

        // 閃爍效果
        const alpha = p.timer < 60 ? (p.timer % 10 < 5 ? 0.4 : 1) : 1;
        ctx.globalAlpha = alpha;
        ctx.font = "26px Arial";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(SKILL_ICONS[p.skill], p.x, p.y);

        // 道具光暈
        ctx.globalAlpha = alpha * 0.3;
        ctx.fillStyle = SKILL_COLORS[p.skill];
        ctx.beginPath();
        ctx.arc(p.x, p.y, 18, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;

        // 玩家拾取判定
        const dx = player.x - p.x;
        const dy = player.y - p.y;
        if (Math.sqrt(dx * dx + dy * dy) < 25) {
          applySkill(p.skill);
          powerUps.splice(i, 1);
          continue;
        }

        if (p.timer <= 0 || p.y > canvas.height + 10) {
          powerUps.splice(i, 1);
        }
      }

      // ─ 更新敵方子彈 ─
      for (let i = enemyBullets.length - 1; i >= 0; i--) {
        const eb = enemyBullets[i];
        eb.x += eb.vx;
        eb.y += eb.vy;

        // 子彈漸變發光
        const grd2 = ctx.createRadialGradient(eb.x, eb.y, 0, eb.x, eb.y, eb.radius);
        grd2.addColorStop(0, "white");
        grd2.addColorStop(1, eb.color);
        ctx.fillStyle = grd2;
        ctx.beginPath();
        ctx.arc(eb.x, eb.y, eb.radius, 0, Math.PI * 2);
        ctx.fill();

        const dx = player.x - eb.x;
        const dy = player.y - eb.y;
        if (Math.sqrt(dx * dx + dy * dy) < player.hitboxRadius + eb.radius) {
          player.hp -= 20;
          enemyBullets.splice(i, 1);
          if (player.hp <= 0) setGameState("GAMEOVER");
          continue;
        }

        if (eb.x < -20 || eb.x > canvas.width + 20 || eb.y < -20 || eb.y > canvas.height + 20) {
          enemyBullets.splice(i, 1);
        }
      }

      // ─ HUD ─
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";

      // 分數
      ctx.fillStyle = "white";
      ctx.font = "bold 22px Arial";
      ctx.fillText(`Score: ${currentScore}`, 20, 38);

      // 血條
      ctx.fillStyle = "#333";
      ctx.fillRect(20, 48, 200, 12);
      ctx.fillStyle = player.hp > 50 ? "#00ffcc" : player.hp > 25 ? "#ffcc00" : "#ff3333";
      ctx.fillRect(20, 48, Math.max(0, (player.hp / player.maxHp) * 200), 12);
      ctx.strokeStyle = "white";
      ctx.lineWidth = 1;
      ctx.strokeRect(20, 48, 200, 12);
      ctx.fillStyle = "white";
      ctx.font = "11px Arial";
      ctx.fillText(`HP: ${player.hp}/${player.maxHp}`, 24, 58);

      // 技能狀態列
      let hx = 20;
      ctx.font = "13px Arial";
      if (player.damageLevel > 1) {
        ctx.fillStyle = SKILL_COLORS.damage;
        ctx.fillText(`⚔️ ATK x${player.damageLevel}`, hx, 80);
        hx += 100;
      }
      if (player.spreadLevel > 0) {
        ctx.fillStyle = SKILL_COLORS.spread;
        ctx.fillText(`💥 SPR Lv${player.spreadLevel}`, hx, 80);
        hx += 100;
      }
      if (player.rapidLevel > 0) {
        ctx.fillStyle = SKILL_COLORS.rapid;
        ctx.fillText(`⚡ SPD Lv${player.rapidLevel}`, hx, 80);
        hx += 100;
      }
      if (player.laserActive) {
        ctx.fillStyle = SKILL_COLORS.laser;
        ctx.fillText(`🔴 LASER ${Math.ceil(player.laserTimer / 60)}s`, hx, 80);
      }

      // 技能取得通知
      for (let i = skillNotices.length - 1; i >= 0; i--) {
        const n = skillNotices[i];
        n.timer--;
        const alpha = Math.min(1, n.timer / 30);
        ctx.globalAlpha = alpha;
        ctx.font = "bold 32px Arial";
        ctx.textAlign = "center";
        ctx.fillStyle = n.color;
        ctx.fillText(`✨ ${n.text}`, canvas.width / 2, canvas.height / 2 - 50 + (120 - n.timer) * 0.3);
        ctx.globalAlpha = 1;
        if (n.timer <= 0) skillNotices.splice(i, 1);
      }

      if (gameState === "PLAYING") {
        animationFrameId = requestAnimationFrame(update);
      }
    };

    update();

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mousedown", handleMouseDown);
      window.removeEventListener("mouseup", handleMouseUp);
      cancelAnimationFrame(animationFrameId);
    };
  }, [gameState]);

  return (
    <div className={`relative w-full h-screen bg-black overflow-hidden ${gameState === "PLAYING" ? "cursor-none" : ""}`}>
      <canvas
        ref={canvasRef}
        width={windowSize.width}
        height={windowSize.height}
        className="block absolute top-0 left-0 w-full h-full"
      />

      {gameState === "MENU" && (
        <div className="absolute inset-0 bg-black/80 flex flex-col items-center justify-center z-10">
          <h1 className="text-6xl font-bold mb-4 text-transparent bg-clip-text bg-gradient-to-r from-teal-400 to-blue-500">
            Galaxy Shooter 東方彈幕版
          </h1>
          <h2 className="text-2xl font-bold mb-6 text-white">- 技能掉落系統 -</h2>
          <div className="grid grid-cols-2 gap-3 mb-8 text-sm text-center max-w-lg">
            <div className="bg-orange-900/40 border border-orange-500/50 rounded-lg p-3">
              <div className="text-2xl mb-1">⚔️</div>
              <div className="text-orange-400 font-bold">傷害強化</div>
              <div className="text-gray-400">子彈傷害倍增</div>
            </div>
            <div className="bg-pink-900/40 border border-pink-500/50 rounded-lg p-3">
              <div className="text-2xl mb-1">💥</div>
              <div className="text-pink-400 font-bold">散彈擴散</div>
              <div className="text-gray-400">發射更多子彈</div>
            </div>
            <div className="bg-teal-900/40 border border-teal-500/50 rounded-lg p-3">
              <div className="text-2xl mb-1">⚡</div>
              <div className="text-teal-400 font-bold">射速提升</div>
              <div className="text-gray-400">子彈發射更快</div>
            </div>
            <div className="bg-red-900/40 border border-red-500/50 rounded-lg p-3">
              <div className="text-2xl mb-1">🔴</div>
              <div className="text-red-400 font-bold">雷射模式</div>
              <div className="text-gray-400">5秒貫穿光束</div>
            </div>
          </div>
          <p className="text-gray-300 mb-8 text-lg text-center leading-relaxed">
            滑鼠控制 / 長按<b>左鍵</b>或<b>空白鍵</b>開火<br/>
            擊殺敵人可能掉落 <b className="text-yellow-400">道具</b>，移動到上方拾取！
          </p>
          <button
            onClick={() => { setScore(0); setGameState("PLAYING"); }}
            className="px-10 py-4 bg-gradient-to-r from-teal-500 to-blue-600 hover:from-teal-400 hover:to-blue-500 text-white font-bold text-2xl rounded-full transition-transform transform hover:scale-110 shadow-lg shadow-teal-500/50"
          >
            開始出擊
          </button>
        </div>
      )}

      {gameState === "GAMEOVER" && (
        <div className="absolute inset-0 bg-black/90 flex flex-col md:flex-row items-center justify-center p-6 z-10 gap-12">
          <div className="flex flex-col items-center bg-neutral-900/90 p-8 rounded-xl border border-neutral-700 shadow-2xl">
            <h2 className="text-5xl font-bold mb-2 text-red-500 drop-shadow-lg">GAME OVER</h2>
            <p className="text-2xl mb-8 text-white">得分: <span className="font-bold text-teal-400">{score}</span></p>
            <form onSubmit={submitScore} className="w-full max-w-sm flex flex-col gap-4">
              <div>
                <label className="block text-sm font-medium mb-1 text-gray-300">玩家名稱</label>
                <input
                  type="text"
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  className="w-full px-4 py-3 bg-neutral-800 border border-neutral-600 rounded text-white focus:outline-none focus:border-teal-500 text-lg"
                  placeholder="輸入大名..."
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1 text-gray-300">送出分數</label>
                <input
                  type="number"
                  value={inputScore}
                  onChange={(e) => setInputScore(Number(e.target.value))}
                  className="w-full px-4 py-3 bg-neutral-800 border border-neutral-600 rounded text-white focus:outline-none focus:border-teal-500 text-lg"
                  required
                />
              </div>
              <button
                type="submit"
                className="mt-4 w-full px-6 py-3 bg-blue-600 hover:bg-blue-500 text-white font-bold text-lg rounded transition-colors"
              >
                刻下大名
              </button>
            </form>
          </div>

          <div className="w-80 bg-neutral-900/90 p-6 rounded-xl border border-neutral-700 shadow-2xl max-h-[80vh] overflow-y-auto">
            <h2 className="text-3xl font-bold mb-6 text-center text-teal-300 border-b border-neutral-700 pb-4">
              幻想鄉排行榜
            </h2>
            <div className="flex flex-col gap-3">
              {leaderboard.length === 0 ? (
                <p className="text-center text-gray-500 py-4">尚無紀錄</p>
              ) : (
                leaderboard.map((entry, index) => (
                  <div
                    key={index}
                    className={`flex justify-between items-center p-3 rounded-lg text-lg ${
                      index === 0 ? "bg-yellow-500/20 text-yellow-400 border border-yellow-500/50" :
                      index === 1 ? "bg-gray-400/20 text-gray-300 border border-gray-400/50" :
                      index === 2 ? "bg-orange-500/20 text-orange-400 border border-orange-500/50" :
                      "text-gray-400 border border-transparent"
                    }`}
                  >
                    <span className="font-bold truncate max-w-[150px]">#{index + 1} {entry.name}</span>
                    <span className="font-mono font-bold">{entry.score}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
