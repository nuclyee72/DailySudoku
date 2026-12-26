/**
 * hubApi.js — ProjectDaily 허브(/ProjectDaily/)가 이 게임 카드를 그릴 때 쓰는 모듈. DOM은 건드리지 않는다.
 * 허브는 이 게임의 저장 형식을 모른다 — 카드 정보 · 오늘 상태 · 달력 · 통계 · 공유 문구를 전부 여기서 받는다.
 * 계산은 게임 통계창과 같은 것(storage · share)을 그대로 쓴다.
 *
 * 모든 게임이 같은 모양: meta · statsKey · status · calendar · stats · calendarShareText · todayShareText
 * 허브는 첫 화면에서 이 파일을 바로 불러오므로, 무거운 모듈(판 계산 등)은 쓰는 함수 안에서 import() 한다.
 */
import { dateStrKST } from './daily/dateUtil.js';
import { summarize, loadProgress, loadStats, STATS_KEY, DAILY_LIMIT_MS, DIST_BUCKETS, FAIL_BUCKETS } from './daily/storage.js';
import { buildCalendarShareText, buildShareText } from './daily/share.js';

/**
 * 허브 카드 정보
 * - modes: 지난 퍼즐 · 통계 모드 탭 ([id, 이름])
 * - dailies: 오늘의 퍼즐 카드 — open = 이 게임 랜딩 버튼 id (허브가 ?open=<id>로 연다)
 * - free: 허브 카드 안에서 고르는 자유 연습 모드 (?free=<mode>) / 없으면 freeOpen 버튼으로 게임 랜딩을 연다
 */
export const meta = {
  title: '데일리 스도쿠',
  icon: '📝',
  firstDate: '2026-09-01',
  modes: [['standard', '스탠다드'], ['extended', '익스텐디드']],
  dailies: [
    { mode: 'standard', open: 'btn-daily-standard', desc: '겹친 2판 · 요소 없음' },
    { mode: 'extended', open: 'btn-daily-extended', desc: '겹친 2판 · 요소 2개' },
  ],
  free: null,
  freeOpen: 'btn-free-play', // 자유 연습은 게임 랜딩 카드 안의 조합 고르기
};

/** 모드별 통계 저장 키 — 값은 { results: { [날짜]: { status, … } } } (허브 홈 · 농장이 끝낸 판을 셀 때) */
export const statsKey = (mode) => STATS_KEY(mode);

const mmss = (ms) => {
  const t = Math.max(0, Math.floor(ms / 1000));
  return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
};

/** 그날 그 모드의 상태 배지 — kind: 'new' | 'playing' | 'solved' | 'failed' (게임 랜딩 배지와 같은 규칙) */
export function status(date, mode) {
  const p = loadProgress(date, mode);
  if (!p) return { text: '플레이 전', kind: 'new' };
  if (p.status === 'solved') return { text: '✅ ' + mmss(p.elapsedMs), kind: 'solved' };
  if (p.status === 'timeout' || p.status === 'gaveup') return { text: p.pct != null ? `❌ ${p.pct}%` : '❌ 실패', kind: 'failed' };
  if (p.status === 'playing' && (p.activeMs ?? 0) >= DAILY_LIMIT_MS) return { text: '❌ 시간 초과', kind: 'failed' };
  return { text: '플레이 중', kind: 'playing' };
}

// 달력 칸 색 — 평균보다 빠를수록 진한 초록(시간) / 완성률이 낮을수록 진한 빨강(%) (게임 달력과 같게)
function solveColor(ms, avg) {
  if (!avg) return 'hsl(145 42% 45%)';
  const k = Math.max(-1, Math.min(1, (avg - ms) / avg));
  return `hsl(145 42% ${46 - k * 12}%)`;
}
function failColor(pct, avg) {
  const p = pct ?? 0;
  if (!avg) return 'hsl(5 58% 52%)';
  const k = Math.max(-1, Math.min(1, (p - avg) / avg));
  return `hsl(5 58% ${48 + k * 11}%)`;
}

/** 달력 칸 — (날짜) => { val, kind: 'solved'|'failed', bg? } | null (기록 없음) */
export function calendar(mode) {
  const { results } = loadStats(mode);
  let wins = 0, solveSum = 0, fails = 0, failSum = 0;
  for (const r of Object.values(results)) {
    if (r.status === 'solved') { wins++; solveSum += r.elapsedMs || 0; } else { fails++; failSum += r.pct || 0; }
  }
  const avgSolve = wins ? solveSum / wins : null;
  const avgFail = fails ? failSum / fails : null;
  return (date) => {
    const r = results[date];
    if (!r) return null;
    return r.status === 'solved'
      ? { kind: 'solved', bg: solveColor(r.elapsedMs, avgSolve), val: mmss(r.elapsedMs) }
      : { kind: 'failed', bg: failColor(r.pct, avgFail), val: `${r.pct ?? 0}%` };
  };
}

/** 숫자 4개 + 분포 막대 */
export function stats(mode) {
  const s = summarize(mode, dateStrKST());
  return {
    played: s.played, winRate: s.winRate, curStreak: s.curStreak, maxStreak: s.maxStreak,
    distTitle: '완성 시간 분포',
    dist: DIST_BUCKETS.map((label, i) => ({ label, count: s.distribution[i], fail: i >= DIST_BUCKETS.length - FAIL_BUCKETS })),
  };
}

/** 📋 달력 공유 문구 */
export function calendarShareText(mode, year, month) {
  const { results } = summarize(mode, dateStrKST());
  return buildCalendarShareText({ variant: mode, results, year, month });
}

/** 오늘 결과 공유 문구 — 오늘 그 모드를 아직 안 끝냈으면 null */
export async function todayShareText(mode) {
  const today = dateStrKST();
  const prog = loadProgress(today, mode);
  if (!prog || prog.status === 'playing') return null;
  const [{ Board }, { reviveStructures }] = await Promise.all([
    import('./core/Board.js'),
    import('./puzzles/reviveStructures.js'),
  ]);
  const res = await fetch(new URL(`../daily/${today}.json`, import.meta.url), { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${today} 퍼즐을 찾을 수 없음`);
  const data = await res.json();
  const vd = data[mode];
  // 저장된 셀로 임시 보드를 만들어 공유 그리드를 계산 (게임 통계창과 같은 방식)
  const board = new Board();
  board.addStructures(reviveStructures(vd.structures));
  board.loadGivens(vd.givens);
  if (prog.cells) board.loadSerialized(prog.cells);
  const solutionMap = new Map((vd.solution ?? []).map((s) => [`${s.row},${s.col}`, s.value]));
  return buildShareText({
    date: today, variant: mode, status: prog.status, elapsedMs: prog.elapsedMs,
    board, solutionMap, shape: data.shape,
  });
}
