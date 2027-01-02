# 国际象棋插件

`Classight.Chess.dll`（插件 ID `chess`，清单版本 1.6.0）提供 Glicko-2 棋力、带时间控制的大厅与棋钟、人机对战（1–9 级）、Stockfish 19 棋局分析、反作弊评估，以及从 chess.com、Lichess 或 PGN 导入对局。权限为 `chess.play`（对弈、观战、分析、导入）和 `chess.review`（赛后复核、反作弊筛查）。

## 规则与记谱

- 服务端 `ChessPosition` 是唯一权威：实时走子、将杀/逼和、子力不足、三次重复、50 回合与 75 回合规则、王车易位和吃过路兵都在服务端校验。`legal` 数组以 UCI 表示（如 `e2e4`、`e7e8q`、`e1g1`）。
- 前端棋谱、回放与导入校验使用与 lichess `chessops` 相同 API 的规则库 `gigachess/chessops`（MIT，见 `web/src/features/chess/rules.ts`），把服务端的易位记法 `e1g1` 转换为 chessops 内部使用的王吃车表示，SAN 由规则库生成。直接使用 `chessops` 会引入 GPL-3.0，本仓库因此采用 MIT 的兼容实现。
- 棋盘使用 Gigaboard 渲染。易位时可将王移至最终落点或同侧车所在格，两种操作均按王的最终落点提交。实战和棋谱回放共用走子动画，易位时王和车同步移动。系统开启「减少动态效果」后直接显示新局面。

## 棋盘外观

在大厅或对局中打开「棋盘外观」，可选择棋盘和棋子样式、调整深浅格颜色、坐标和底图强度，也可为黑白双方的 12 种棋子分别选择图片。每张图片支持 PNG、JPEG 或 WebP，最大 5 MB。图片在浏览器内缩放并按当前账号保存在本设备，无需上传服务器。「恢复默认」会清除自定义内容。部分预设棋子需要联网，如资源加载失败则自动改用内置棋子。

## 棋力（Glicko-2）

- 每位玩家一条 `classight_chess_ratings` 记录：`Rating`（初始 1500）、`Deviation`（初始 350）、`Volatility`、`Games`、`Wins`、`Losses`、`Draws`、`Peak`。
- 对局默认计入棋力（`rated=true`）；`rated=false` 为友谊对局，不影响评分。和棋双方各记 0.5。
- 对局结束后按 Glicko-2（τ=0.5，Glickman 算法）同时更新双方，取赛前评分作为对手值。`GET /api/v1/plugins/chess/api/games/rating` 返回自己的评分与排名，`/leaderboard` 返回前 50 名。
- 大厅与对局界面会显示双方棋力。

## 大厅与时间控制

- 创建对局可指定 `initialSeconds`（30–7200，默认 600）与 `incrementSeconds`（0–180，默认 0）以及 `rated`（默认 true）：`POST /api/v1/plugins/chess/api/games?initialSeconds=300&incrementSeconds=3&rated=true`。
- 加入（`/join`）时初始化双方棋钟并开始计时；每步在服务端扣除思考时间、加入每步加秒；某方时间耗尽时，正在轮询的 `GET /games/{id}` 或下一步尝试会判 `timeout`，对手获胜。
- 大厅返回 `open`（等待中的挑战，含棋力、时间控制）、`mine`（我的对局）与 `me`（我的棋力）。对局视图包含 `whiteTimeMs`、`blackTimeMs`、`lastMoveAt`、`serverNow`、`moveTimes` 供客户端倒计时。`moveTimes` 记录每步实际用时（毫秒），用于反作弊评估。

## 实时观战

大厅的 `live` 列出最近更新的其他成员双人对局，最多 100 局。选择「观战」或打开 `/center/chess?watch={id}` 即可进入。双方和观众都可在对局期间复制观战链接。需要登录并拥有 `chess.play` 权限。人机、待加入和已取消的棋局不提供观战。

- `GET /api/v1/plugins/chess/api/games/{id}/spectate?after={revision}` 首次省略 `after`，后续按版本长轮询，每次最多等待 18 秒。对局结束后 30 分钟内仍能打开链接回看。
- 观众可以翻转棋盘、选择棋步或跳回直播。回看时棋钟显示双方的实时剩余时间，新着法只更新棋谱。观众不占对局席位，接口不提供可执行走法、和棋申请或逐步用时。走子、离开和申请和棋由服务端校验参赛身份。
- 对局结束后可进入「棋局分析」。观战期间不显示引擎推荐。

## 人机对战（AI）

- 大厅「人机对战」：选择难度 1–9 与执白/执黑，`POST /api/v1/plugins/chess/api/games/bot`，请求体 `{level, side}`（`side` 为 **AI** 所执颜色：`"white"` / `"black"`）。创建后立即开始，状态直接为 `playing`，无需等待加入。
- 人机对局**不限时、不计棋力**（`initialSeconds=0`、`rated=false`，不写 Glicko-2、不进入排行榜与公平竞赛复核列表）；在大厅只出现在「我的对局」。
- 玩家每走一步后，服务端在同一个请求内自动计算并落下一步 AI 着法，因此 `moves` 通常一次增加 2 手；AI 执白时创建响应里已包含其第一手。玩家不能替 AI 走棋（轮到 AI 方时 `/move` 返回 409）。
- `room` 与对局视图新增 `botSide`（`null` 表示双人对局）与 `botLevel`；AI 侧玩家 ID 为 `Guid.Empty`，`whiteName`/`blackName` 为 `AI · Lv.{level}`，AI 侧 `whiteRating`/`blackRating` 为 0，前端不显示评分与棋钟。

### 配置 Lichess 八档棋力与 Stockfish 19 九级 AI

在服务器安装 [Fairy-Stockfish](https://fairy-stockfish.github.io/download/) 的 8×8 或全变体版本，赋予服务账号执行权限。在 daemon 同目录的 `config/appsettings.Local.json` 中合并下列配置并重启。相对路径从 daemon 目录算起。Windows 可将第一个路径改成 `engines/fairy-stockfish.exe`。

```json
{
  "Chess": {
    "FairyStockfishPath": "engines/fairy-stockfish",
    "StockfishPath": "/usr/games/stockfish"
  }
}
```

在支持 BMI2 的 Debian x86-64 服务器上，可从主程序目录运行以下命令。需要已安装 GitHub CLI，其他架构请从 [Fairy-Stockfish 14 发布页](https://github.com/fairy-stockfish/Fairy-Stockfish/releases/tag/fairy_sf_14)选择匹配的版本并单独核对校验值。仓库不包含引擎二进制文件。

```bash
(
  set -eu
  test "$(uname -m)" = x86_64 && grep -qw bmi2 /proc/cpuinfo || exit 1
  sudo apt-get install stockfish
  tmp=$(mktemp -d)
  gh release download fairy_sf_14 -R fairy-stockfish/Fairy-Stockfish -p fairy-stockfish_x86-64-bmi2 -D "$tmp"
  echo "9c8ff22d7474100cf067a8f2a83b278619369997aa9d0e69284c465f160e3419  $tmp/fairy-stockfish_x86-64-bmi2" | sha256sum -c -
  sudo install -Dm755 "$tmp/fairy-stockfish_x86-64-bmi2" engines/fairy-stockfish
  rm "$tmp/fairy-stockfish_x86-64-bmi2"
  rmdir "$tmp"
  sudo systemctl restart classight
)
```

人机对局第 **1–8 级**优先读取 `FairyStockfishPath`。未设置时依次查找 PATH 或 `/usr/games` 中的 `fairy-stockfish`、已配置的复核引擎、PATH 或 `/usr/games` 中的 `stockfish`。第 **9 级**固定使用 Stockfish（`Chess:StockfishPath`，未配置时查找 PATH 或 `/usr/games` 中的 `stockfish`），保留 NNUE、Skill 20、深度 28、每步上限 2000 ms，是独立于 Lichess fishnet 八档的最强档位。服务端通过 UCI 查询可用的 Skill Level 范围，`GET /api/v1/plugins/chess/api/games/bot/options` 返回引擎名称、每档参数、可用性与对应引擎（`levels[].engine`）。Fairy-Stockfish 14 支持全部 1–8 档；Stockfish 17.1/19 只接受 0–20，因而只开放第 4–9 档。缺少引擎、引擎报错或所选档位不可用时，服务返回 503，保留原对局进度，玩家可以在恢复后重试。

等级参数与 [Lichess fishnet 棋力表](https://github.com/lichess-org/fishnet/blob/main/src/api.rs#L223-L256) 一致。Fairy-Stockfish 使用标准棋、经典评估、单线程和单条主变，整盘着法一并传入。搜索在深度或用时先达到上限时结束。引擎版本、硬件和搜索随机性都会影响具体落子。[fishnet 引擎选择](https://github.com/lichess-org/fishnet/blob/main/src/queue.rs#L537-L542) · [评估方式](https://github.com/lichess-org/fishnet/blob/main/src/assets.rs#L143-L154) · [UCI 搜索参数](https://github.com/lichess-org/fishnet/blob/main/src/stockfish.rs#L227-L341)

| 等级 | Skill Level | 搜索深度 | 每步用时上限 |
| --- | ---: | ---: | ---: |
| 1 | -9 | 5 | 50 ms |
| 2 | -5 | 5 | 100 ms |
| 3 | -1 | 5 | 150 ms |
| 4 | 3 | 5 | 200 ms |
| 5 | 7 | 5 | 300 ms |
| 6 | 11 | 8 | 400 ms |
| 7 | 16 | 13 | 500 ms |
| 8 | 20 | 22 | 1000 ms |
| 9 | 20 | 28 | 2000 ms（Stockfish 19，保留 NNUE） |

### 安装 Stockfish 19

分析功能、第 9 级 AI 与反作弊复核都使用 `Chess:StockfishPath`。生产环境安装 Stockfish 19 到 `/opt/classight/engines/stockfish` 并把配置指向它（也可放到 `/usr/games/stockfish`）。官方 Stockfish 19（`sf_19`）不提供预构建校验文件；生产当前使用的 AVX2 自编译二进制 SHA-256 为 `2105944a67f2e77305d43aa7b337a5a7707a9323f36968817a60a385e8a10cdd`（`id name Stockfish 19`，Skill Level 0–20，内置 NNUE）。通用 x86-64 二进制可从官方 Release 的 `stockfish-linux-x86-64-universal.tar.gz` 解压；带 AVX2 的服务器也可从 `sf_19` 源码（`make net` 下载对应 NNUE 后 `make -j2 build ARCH=x86-64-avx2`）编译。确认 `stockfish` 以 `uci` 输出 `id name Stockfish 19` 且 `Skill Level` 为 0–20。

## 反作弊评估

- 完整复核仍由 Stockfish 完成（`POST /games/{id}/review`，需要 `Chess:StockfishPath` 或 PATH/`/usr/games/stockfish`），返回每方引擎首选吻合率、平均厘兵损失、状态切换检测器（OpenChessAnticheat 的 C# 移植）以及 `antiCheat` 报告。
- `antiCheat` 为 0–100 分及 `low` / `medium` / `high` 等级，综合以下信号：引擎首选吻合率、平均损失、低损失连续片段（Toggle 模式）、命中首选时的超快落子比例等。`factors` 列出命中的特征代码。
- `GET /games/{id}/anti-cheat` 提供不依赖引擎的用时筛查（仅根据 `moveTimes` 计算）。
- 该分数只用于提示人工复核，不自动处罚。

## 棋局分析（对标 Lichess）

- 棋局页新增「分析」页签：可在棋盘上自由走子、撤销/重做、翻转、载入起始局面、自己的已结束对局、导入的对局或直接粘贴 FEN；棋盘右侧显示白方视角评估条、Stockfish 19 多路候选主变（默认 3 路）、最佳着法箭头、搜索深度/节点/用时。
- 棋盘和右栏固定并排，候选着法与棋谱独立滚动。窄屏改为上下布局。方向键左右逐步回看，Home 和 End 到达首尾，也可以自动播放。
- 点击候选行走第一步，点击行尾播放按钮演示整条主变。试走分支时可以返回原谱，恢复分叉前的棋步与整局报告。在「载入」中可复制 FEN 和导出当前线路的 PGN。
- 可选深度 12、14、16 和 1–5 路候选。引擎分数以白方为正，界面将厘兵转换为兵。翻转棋盘时评估条随之翻转。
- 整局报告可拖动曲线、点击评价分类或定位下一处失误。取消后可重新开始，页面会复用已计算的局面。
- 「分析整局」会按顺序分析每一手后的局面（深度 12、2 路，服务端串行），生成白方视角评估曲线、每步质量标记（最佳/优秀/良好/不精确/失误/重大失误，按胜率损失 10%/20%/30% 阈值）与点击跳转；分析仅供复盘参考，不等同于反作弊结论。
- 接口：`POST /api/v1/plugins/chess/api/analysis`，body `{fen, depth? (8–18，默认 14), multiPv? (1–5，默认 3)}`；需要 `chess.play`，每用户每分钟最多 240 次（覆盖长对局逐半步整局分析），原生分析请求串行执行；每请求 `go depth D movetime 3000` 且总超时 10 秒，超时/失败返回 `chess.engine_timeout` / `chess.engine_failed` / `chess.engine_missing`。将杀/逼和终局直接返回 `terminal` 与空候选，不启动引擎。
- 单次分析不落库；整局分析由前端逐局面请求，因此不会占用服务端长任务。引擎与 CPU 资源有限时分析会排队，长时间占用可能影响人机对弈，请按使用量调整限流。

## 外部对局导入

所有接口要求 `chess.play`，仅能查看/删除自己导入的数据。

| 接口 | 说明 |
| --- | --- |
| `POST /api/v1/plugins/chess/api/imports/pgn` | `{pgn, source?}`；支持一局或由 `[Event ...]` 分隔的多局 PGN（单次最多 20 局，512 KB）。 |
| `POST /api/v1/plugins/chess/api/imports/chesscom` | `{username, max?}`；读取 chess.com 公开档案最近 3 个月归档中的标准棋局，默认 10 局、最多 20。 |
| `POST /api/v1/plugins/chess/api/imports/lichess` | `{username, max?}`；通过 Lichess 公开 PGN 导出接口读取最近对局。 |
| `GET /api/v1/plugins/chess/api/imports` | 我导入的对局摘要列表（按导入时间倒序，最多 100 条）。 |
| `GET /api/v1/plugins/chess/api/imports/{id}` | 单局详情：`moves`（UCI）、`finalFen`、完整 PGN。 |
| `DELETE /api/v1/plugins/chess/api/imports/{id}` | 删除自己的导入记录。 |

- 导入时服务端逐条重放着法，SAN 支持易位 `O-O`/`O-O-O`、升变 `=Q`、将军/将杀后缀、注释 `{}`、变例 `()`、NAG（`$1`、`$14` 等）、`e.p.` 后缀、独立 `!`/`?` 标注与 UTF-8 BOM；变例内的着法会被忽略而不是截断主线路。任何无法识别或非法的着法都会导致该局被拒绝。重复导入同一 `externalId` 的对局会被跳过。Lichess `Event "Casual …"` 会标记 `rated=false`。
- chess.com 与 Lichess 使用公开 API，服务器需能出站访问 `api.chess.com` 与 `lichess.org`；调用失败会返回 `chess.import_not_found`、`chess.import_unreachable`、`chess.import_timeout` 或 `chess.import_failed`。每次导入限制为每分钟 12 次。
- 前端「对局导入」面板可选择平台、输入用户名或粘贴 PGN；导入的对局可逐手回放（SAN 记谱），并在棋盘上显示。

## 数据库

- 新表：`classight_chess_ratings`、`classight_chess_imports`；`classight_chess_games` 新增 `InitialSeconds`、`IncrementSeconds`、`Rated`、`WhiteTimeMs`、`BlackTimeMs`、`LastMoveAt`、`StartedAt`、`MoveTimes`、`RatedApplied`、`BotSide`（`VARCHAR(8) NULL`）、`BotLevel`（`INTEGER NOT NULL DEFAULT 0`）。`Deviation`/`Volatility` 使用 `DOUBLE PRECISION`（PostgreSQL 兼容；MySQL/SQLite 同样接受）。
- 升级时插件在首次请求自动检查并补列/建表（幂等），需要数据库账号具备建表与修改表结构权限；进行中的旧对局会以当前剩余时间初始化棋钟。建议升级前备份数据库。
