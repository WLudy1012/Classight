import { useTranslation } from 'react-i18next'

const zh = {
  title: '国际象棋', create: '创建棋局', resume: '继续棋局', open: '等待加入', mine: '我的棋局', join: '执黑加入',
  tabs: { lobby: '大厅', import: '对局导入', review: '复盘', label: '国际象棋页面导航' },
  lobbySubtitle: '选择用时开始对局，或应战大厅里等待的同学。', activeGameHint: '你有一局尚未结束，先回去继续吧。', ratingStartHint: '完成第一盘计分对局后显示棋力。', waitingHint: '等待对手加入；同学会在大厅看到这盘棋。',
  aiTitle: '人机对战', aiLevel: '难度', aiLevelName: '等级 {{n}}', aiSide: '我执', aiWhite: '我执白', aiBlack: '我执黑', aiStart: '开始人机对战',
  aiPartial: '当前引擎只支持部分等级。管理员可配置 Chess.FairyStockfishPath 开启完整的 8 级难度。',
  aiUnavailable: '人机对战暂不可用。请管理员检查服务器的 Stockfish 或 Fairy-Stockfish 配置。',
  aiHint: '不计棋力、不限时；你走一步后电脑会自动应招。', aiChip: '人机 · 等级 {{n}}', aiUnrated: '人机对局不计棋力',
  emptyOpen: '目前没有人在等对手。你可以创建一局，邀请同学执黑加入。', emptyMine: '你的对局会出现在这里。',
  back: '返回大厅', retry: '重试', loading: '正在读取棋局…', reconnect: '连接中断，正在重新连接…',
  waiting: '等待对手', playing: '对弈中', cancelled: '已取消', resigned: '认输', checkmate: '将死', stalemate: '逼和',
  repetition: '重复局面和棋', moveLimit: '无吃子或兵移动和棋', material: '子力不足和棋', timeout: '超时判负',
  white: '白方', black: '黑方', wins: '胜', turn: '行棋', yourTurn: '轮到你行棋', opponentTurn: '等待对手行棋',
  check: '将军', board: '棋盘', empty: '空格', moves: '棋谱', noMoves: '尚未走棋', from: '起点', to: '落点',
  cancel: '取消棋局', cancelBody: '这个房间将从大厅移除。', resign: '认输', resignBody: '认输后，对手将获胜。',
  promotion: '兵升变为', close: '取消', claim: '申请和棋', openGame: '查看棋局', versus: '对', you: '你',
  notices: '棋盘与分析组件许可', review: '公平竞赛复核', reviewGame: '已结束的棋局', analyze: '分析棋谱', emptyReview: '暂无已结束的双人棋局。',
  noEngine: '服务器尚未配置 Stockfish。请在设置文件中填写 Chess.StockfishPath 或安装到 PATH 后刷新。',
  reviewHelp: '仅供人工复核。分析从第 7 回合起，最多覆盖 80 个半回合，跳过唯一合法着法和将杀评分。单盘统计无法判定作弊。',
  samples: '有效样本', match: '引擎首选吻合率', loss: '平均损失（厘兵）', streak: '模型低损失最长连续样本', short: '有效样本不足 8 步', depth: '搜索深度', details: '逐步数据', ply: '半回合', diff: '首选与次选分差', language: 'zh-CN',
  played: '实战', firstChoice: '首选', cpLoss: '损失',
  pieces: { k: '王', q: '后', r: '车', b: '象', n: '马', p: '兵' } as Record<string, string>,

  // rating / lobby
  myRating: '我的棋力', rating: '棋力', unratedPlayer: '未定级', rank: '排名', gamesPlayed: '场次', record: '胜 / 和 / 负', peak: '最高', deviation: '误差 ±{{rd}}',
  leaderboard: '棋力排行', emptyLeaderboard: '还没有棋力记录，下完一盘计分对局就会出现。', quickPair: '快速开始', rated: '计入棋力', casual: '友谊对局',
  timeControl: '用时', increment: '每步加秒', minutes: '分钟', seconds: '秒', freeTime: '不限时', timeControlHint: '选择用时后创建棋局，等待同学加入。',
  openChallenges: '等待挑战', joinAsBlack: '执黑应战', noClock: '不限时', custom: '自定义', quick: '快速',
  ratingChangeSoon: '对局结束后棋力自动更新',
  whiteClock: '白方用时', blackClock: '黑方用时', lowTime: '时间紧张',

  // import
  importTitle: '对局导入', importHelp: '从 chess.com、Lichess 导入公开对局，或粘贴 PGN。所有着法都会按标准规则逐条重放校验后存入你的对局库。',
  importFromChessCom: 'chess.com', importFromLichess: 'Lichess', importPgn: 'PGN 文本', importUsername: '平台账户名',
  importUsernamePlaceholder: '例如 penguingim1', importPgnPlaceholder: '粘贴一局或多局 PGN，例如 1. e4 e5 2. Nf3 …', importMax: '最多导入局数',
  importAction: '导入', importing: '导入中…', importedCount: '已导入 {{imported}} 局，跳过重复 {{skipped}} 局', importedNone: '没有可导入的对局',
  importedList: '我的外部对局', noImports: '还没有导入的对局', replay: '回放', deleteImport: '删除导入', importDeleteConfirm: '删除这局导入记录？',
  source: { chesscom: 'chess.com', lichess: 'Lichess', pgn: 'PGN' } as Record<string, string>,
  resultDraw: '和棋', resultUnknown: '未完成', start: '起点', prev: '上一步', next: '下一步', end: '终局', moveNumber: '第 {{n}} 步', loadingGame: '正在读取回放…',
  importedBy: '导入于 {{time}}',

  // anti-cheat
  antiCheat: '反作弊评估', antiCheatHelp: '综合引擎首选吻合度、厘兵损失、连续命中与落子用时给出筛查分；仅供人工复核，不能据此处罚。',
  suspicion: '可疑度', suspectLevel: { low: '低', medium: '中', high: '高' } as Record<string, string>,
  factors: {
    engine_match: '引擎首选吻合率高', low_cp_loss: '平均损失很低', long_top_streak: '模型低损失连续片段很长', pattern_evidence: '检测到状态切换模式',
    fast_top_moves: '快速落子且多数命中首选', instant_top_moves: '首选着法几乎不耗时', very_fast_moves: '整体落子速度异常快',
  } as Record<string, string>,
  factorsTitle: '命中特征', noFactors: '未发现明显可疑特征', timing: '平均每步用时', fastRatio: '1.5 秒内落子占比', noMoveTimes: '缺少用时数据，仅依据引擎证据评分',
  averageMs: '{{n}} 毫秒', screening: '用时筛查', reviewNoEngine: '反作弊筛查结果仅在完成引擎复核后给出。',
}

const en: typeof zh = {
  title: 'Chess', create: 'Create game', resume: 'Resume game', open: 'Open seats', mine: 'My games', join: 'Join as Black',
  tabs: { lobby: 'Lobby', import: 'Import games', review: 'Review', label: 'Chess navigation' },
  lobbySubtitle: 'Pick a time control to start, or accept a challenge waiting in the lobby.', activeGameHint: 'You have an unfinished game — head back and continue.', ratingStartHint: 'Your rating appears after your first rated game.', waitingHint: 'Waiting for an opponent to join from the lobby.',
  aiTitle: 'Play the computer', aiLevel: 'Level', aiLevelName: 'Level {{n}}', aiSide: 'I play', aiWhite: 'White', aiBlack: 'Black', aiStart: 'Play vs computer',
  aiPartial: 'Some levels are unavailable. An administrator can configure Chess.FairyStockfishPath for all eight levels.',
  aiUnavailable: 'Computer play is unavailable. Ask an administrator to check Stockfish or Fairy-Stockfish.',
  aiHint: 'Unrated and untimed. The computer answers automatically after each of your moves.', aiChip: 'AI · Lv.{{n}}', aiUnrated: 'Computer games do not affect ratings',
  emptyOpen: 'No one is waiting for an opponent. Create a game to open a seat for a classmate.', emptyMine: 'Your games will appear here.',
  back: 'Back to lobby', retry: 'Retry', loading: 'Loading game…', reconnect: 'Connection interrupted. Reconnecting…',
  waiting: 'Waiting for opponent', playing: 'In play', cancelled: 'Cancelled', resigned: 'Resignation', checkmate: 'Checkmate', stalemate: 'Stalemate',
  repetition: 'Draw by repetition', moveLimit: 'Draw by move count', material: 'Draw by insufficient material', timeout: 'Time forfeit',
  white: 'White', black: 'Black', wins: 'wins', turn: 'to move', yourTurn: 'Your move', opponentTurn: 'Opponent to move',
  check: 'Check', board: 'Board', empty: 'empty', moves: 'Moves', noMoves: 'No moves yet', from: 'From', to: 'To',
  cancel: 'Cancel game', cancelBody: 'This room will be removed from the lobby.', resign: 'Resign', resignBody: 'Your opponent will win this game.',
  promotion: 'Promote pawn to', close: 'Cancel', claim: 'Claim draw', openGame: 'View game', versus: 'vs', you: 'you',
  notices: 'Board and analysis licenses', review: 'Fair-play review', reviewGame: 'Completed game', analyze: 'Analyze moves', emptyReview: 'No completed games yet.',
  noEngine: 'Stockfish is unavailable. Set Chess.StockfishPath in the server configuration or install it on PATH, then refresh.',
  reviewHelp: 'For human review. Evaluates up to 80 plies from move 7, excluding forced moves and mate scores. One game cannot establish cheating.',
  samples: 'Samples', match: 'Engine first choices', loss: 'Mean loss (centipawns)', streak: 'Longest modeled low-loss run', short: 'Fewer than 8 samples', depth: 'Search depth', details: 'View individual moves', ply: 'Ply', diff: 'First vs second choice gap', language: 'en',
  played: 'Played', firstChoice: 'Best', cpLoss: 'Loss',
  pieces: { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' },

  myRating: 'My rating', rating: 'Rating', unratedPlayer: 'Unrated', rank: 'Rank', gamesPlayed: 'Games', record: 'W / D / L', peak: 'Peak', deviation: 'RD ±{{rd}}',
  leaderboard: 'Rating leaderboard', emptyLeaderboard: 'No ratings yet. Finish a rated game to appear here.', quickPair: 'Quick pair', rated: 'Rated', casual: 'Casual',
  timeControl: 'Time control', increment: 'Increment', minutes: 'min', seconds: 'sec', freeTime: 'Untimed', timeControlHint: 'Pick a time control and create a game for a classmate to join.',
  openChallenges: 'Open challenges', joinAsBlack: 'Join as Black', noClock: 'Untimed', custom: 'Custom', quick: 'Quick',
  ratingChangeSoon: 'Ratings update when the game ends',
  whiteClock: 'White clock', blackClock: 'Black clock', lowTime: 'Low on time',

  importTitle: 'Import games', importHelp: 'Import public games from chess.com or Lichess, or paste PGN. Every move is replayed through the standard rules before it enters your game library.',
  importFromChessCom: 'chess.com', importFromLichess: 'Lichess', importPgn: 'PGN text', importUsername: 'Platform username',
  importUsernamePlaceholder: 'e.g. penguingim1', importPgnPlaceholder: 'Paste one or more PGN games, e.g. 1. e4 e5 2. Nf3 …', importMax: 'Max games',
  importAction: 'Import', importing: 'Importing…', importedCount: 'Imported {{imported}} games, skipped {{skipped}} duplicates', importedNone: 'No games to import',
  importedList: 'My imported games', noImports: 'No imported games yet', replay: 'Replay', deleteImport: 'Delete import', importDeleteConfirm: 'Delete this imported game?',
  source: { chesscom: 'chess.com', lichess: 'Lichess', pgn: 'PGN' },
  resultDraw: 'Draw', resultUnknown: 'Unfinished', start: 'Start', prev: 'Previous', next: 'Next', end: 'End', moveNumber: 'Move {{n}}', loadingGame: 'Loading replay…',
  importedBy: 'Imported {{time}}',

  antiCheat: 'Anti-cheat assessment', antiCheatHelp: 'Screening score from engine first-choice agreement, centipawn loss, streak evidence and move times. For human review only; never a verdict.',
  suspicion: 'Suspicion', suspectLevel: { low: 'Low', medium: 'Medium', high: 'High' },
  factors: {
    engine_match: 'High engine first-choice agreement', low_cp_loss: 'Very low mean loss', long_top_streak: 'Long modeled low-loss run', pattern_evidence: 'Toggle pattern evidence',
    fast_top_moves: 'Fast moves that mostly match the engine', instant_top_moves: 'First-choice moves take almost no time', very_fast_moves: 'Unusually fast moves overall',
  },
  factorsTitle: 'Signals', noFactors: 'No notable signals', timing: 'Average time per move', fastRatio: 'Moves under 1.5 s', noMoveTimes: 'No move-time data; scored from engine evidence only',
  averageMs: '{{n}} ms', screening: 'Timing screening', reviewNoEngine: 'Anti-cheat screening is reported once the engine review completes.',
}
export function useWords() { return useTranslation().i18n.language?.startsWith('en') ? en : zh }
export type Words = typeof zh
