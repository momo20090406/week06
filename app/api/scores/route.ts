import { NextResponse } from 'next/server';
import { promises as fs } from 'fs';
import path from 'path';

interface ScoreEntry {
  name: string;
  score: number;
}

const dataDir = path.join(process.cwd(), 'data');
const filePath = path.join(dataDir, 'scores.json');

async function getLeaderboard(): Promise<ScoreEntry[]> {
  try {
    // 檢查 data 資料夾是否存在，若無則建立
    await fs.mkdir(dataDir, { recursive: true });
    
    try {
      // 嘗試讀取檔案
      const fileData = await fs.readFile(filePath, 'utf-8');
      return JSON.parse(fileData);
    } catch (error: any) {
      // 若檔案不存在 (ENOENT)，建立預設檔案並回傳預設陣列
      if (error.code === 'ENOENT') {
        const defaultData: ScoreEntry[] = [
          { name: 'Player1', score: 500 },
          { name: 'Player2', score: 300 },
          { name: 'Player3', score: 100 },
        ];
        await fs.writeFile(filePath, JSON.stringify(defaultData, null, 2), 'utf-8');
        return defaultData;
      }
      throw error;
    }
  } catch (error) {
    console.error('Error reading leaderboard:', error);
    return [];
  }
}

export async function GET() {
  const leaderboard = await getLeaderboard();
  // 將分數由高到低排序
  const sortedLeaderboard = leaderboard.sort((a, b) => b.score - a.score);
  return NextResponse.json({ success: true, data: sortedLeaderboard });
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { name, score } = body;

    if (!name || typeof score !== 'number') {
      return NextResponse.json({ success: false, error: 'Invalid data' }, { status: 400 });
    }

    const leaderboard = await getLeaderboard();
    
    // 加入新成績
    leaderboard.push({ name, score });

    // 排序後寫回檔案
    const sortedLeaderboard = leaderboard.sort((a, b) => b.score - a.score);
    await fs.writeFile(filePath, JSON.stringify(sortedLeaderboard, null, 2), 'utf-8');

    return NextResponse.json({ success: true, message: 'Score saved' });
  } catch (error) {
    console.error('Error saving score:', error);
    return NextResponse.json({ success: false, error: 'Server error' }, { status: 500 });
  }
}
