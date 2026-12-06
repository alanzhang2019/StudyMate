# 爱讲题 / hl-platform / StudyMate 红线索引
> 完整历史在 `MEMORY-detail.md`（含 2026-12-05 清理前全文快照）和 `2026-*.md` 日志；**动手前按领域读 detail**，本文件只留当前红线与反转。
> 四线：StudyMate(`/`,master) · hl(`/ai`) · wrong-notebook(`/wrong-notebook`) · videoclass(8021)；hl 工作副本 `.workbuddy/wn-b206/hl-platform`（独立 git）。

## 上线与真库
- **hl**：活文件是容器 `/app/server.js`（`server/server.js` 死副本）；commit→push→线上 fetch+reset --hard→`deploy/deploy-hl-platform.sh`；改 server 必 restart 并查 PID1 etime，只改 public 不重启。写真库 `docker exec -e DB_FILE=/data/app.db`；`D.run/D.all(sql,...p)` 参数逐个传；真加载 server/* 必须容器内跑。push 走 SSH 443（私钥 `~/.ssh/id_ed25519_github`），22 常被重置。
- **wrong-notebook**：线上现行源码 `/home/ubuntu/wrong-notebook/src` 与主仓 `third-party/wrong-notebook` 一致；`/home/ubuntu/studymate/third-party/wrong-notebook` 是旧基线，禁用其部署。Docker build 常卡 apk ⇒ 热补丁 `.next` chunk + restart，并同步 host/主仓源码，绝不 `up -d` 旧镜像；改前比 sha、备份 `data/dev.db`；版本串不变不算验收。

## 判据纪律
- 正证+反证都要落可达路径，先全仓 grep 旧契约；纯函数绿≠接线通，关键交互用隔离库真 HTTP/真浏览器/真模型，线上真库逐字验。
- 同文件批量替换用一次性脚本，禁并行 Edit；Python 批量改文本用字节读写并归一 CRLF；提交前 `git diff --check`。版本串只锚标记本身不锚尾引号，追加标记后全仓排查历史反证；管理端 js 改前查 `server.js:310 ASSET_V_FILES`。
- 已知基线红：C13/K15/N10、`_uicheck`、`_b202`、`_paperleak*`、`_parity*` 等；`_b322papercheck` D1/D2/D3/F3 在 clean HEAD 也红（D1-D3 是本地样例建卷失败、F3 是 @media 计数基准过期）；500 HEAD 另有 `_chatgrowthcheck` C/E/F/H7、`_b141check` I0、`_b189check` B2/B3/B4/B6/D1、`_b207check` pet.js 隔离求值、`_b445check` A7、`_marketcheck` A1/A2/E5（clean HEAD 也红，`_chatgrowthnegative` 因此反证作废）；真浏览器判据带 `NODE_PATH=C:/Users/Administrator/.workbuddy/binaries/node/workspace/node_modules`；新判据文件 CRLF 归一再 add。

## 现行口径（反转优先；细目查 detail）
- **钱/额度**：385 各50/天；398/399 重置只清次数+水位线，申请只 pending、审批走 `resetToday()`；445 发奖余额上限=0；WNPAPER 只收题不给答案，三条解题器对 paperScanId 不挂载。
- **卡/成长**：445 反转 394/395：市场按有效档（base/抽到最高/买来的取高），SR上限80；抽到SSR对战+800但 `listCard` 锁基础档；买卡只进 extra；501 补空档回退：`blindbox_collection.rarity` 为空时按 `panelOfKnowledge().baseRarity` 取基础档，合法 C/R 不被现算面板反向抬高。407 只有答对加成长值；日界 UTC+8；490 防刷（`stemguard` 只管 choice 卡、同知识点同题干日限一次、相关判据改0）。**500b 反转 189/500：`exam_pass` 三档已废；`score.rate≥60` 只是资格线，成长值取卷面实际得分 `earnedPoints`（legacy 回落 `score.right`），59% 以下或没有实际得分一分不发，不设单卷 100 封顶，日上限 300；`assess_pass` 仍旧三档、`map_exam_pass` 仍得分率制；卷首文案同步；501 卡片空档回退版本串 `-srlist501`。** **503 反转 map_exam_pass 日上限 300→500（真库一天 4 场已 382，300 静默截断第 5 场满分卷）；capped/alreadyRewarded 的 0 分必须落 `map_exam_attempts.growth_json` 并回包说明真因，前端不再笼统显示「本次未增加」；`historyDetail` 查账本真列 `source_card_id`（不是 `ref`）；版本串 `-mapcap503`。**
- **年级/出题**：492 只挡明显过简送分题、不封顶难题；450 窄口径安全求值；质检只认 `ok:false`；479/480 禁同素材换题型、教材题按页码注入；`DUP_FLOOR=0.6` 不动；494 无表题下发层兜底。476 数位验算真值在 `arithguard.js`。**502 补知识库单元测试的组卷缺口：`exam.fillPaper` 旧去重只比 `c.question`，错题本把选择题原文改成填空（题干内嵌 A/B/C/D）时漏判；现在 `exampaper.sameMaterialDup()` 抽 markdown 选项行 + 题干同源 + ≥2 选项重合才判重，双向跨大题组拦截；同问句异选项/同选项异题不误伤。版本串 `-dupguard502`；479/480/490 只覆盖模型卷/教材蓝本/choice 卡，不覆盖这条卡池+错题本组卷链路。**
- **496 答案键总闸**：hl `answerguard.js` / WN `answer-key-guard.mjs` 验纯数字等式与「正确…故不正确」；坏参考答案返回 `reference_error`，禁止 false→true，生成/落库/判卷三处接线。窄口径，不替代领域解题。
- **497 有序数对判分**：WN `ordered-pair-guard.mjs` 在 `matchOne()` 数字集合匹配**之前**按 x/y 位置比；`P(4,2)=(4,2)` 但 `(4,2)≠(2,4)`，单边数对也拦。judge 路由在「规则全对短路」前确定性锁坐标，prompt 加第11条，AI 合并后再锁一次；`ordered_pair_locked`。热补丁 client/SSR/judge 三块并同步 host+主仓，版本串 `-orderedpair497`。
- **498 卷子目录**：WN 按 `paperScanId` 归集拍卷题，标题取 `PaperScan.title`（缺则日期兜底），单题落 `__ungrouped__`；list/notebooks 接口附 `paperGroups`，学科卡片下二级目录+列表 chip 筛选，打印同步。热补丁 8 块，异步 IIFE 必须 `await`，否则字段静默丢失；版本串 `-paperdir498`。
- **499 知识卡学科**：`subjectguard.js` 只对 bio-geo/general/空学科做窄口径历史纠错（朝代/人物/事件/制度/文物），显式 chinese/math/physics 不动；建卡+AI草稿+prompt 三处接线，`GET /api/cards` 透传 subject。WN 导入旧 `CN_TO_SUBJECT` 的 science/social 改为白名单值，反查读 `subjects.SUBJECT_NAME`。版本串 `-cardsubject499`。
- **错题本**：436 先批卷再收题；493 警示行清洗+4次带图失败后纯文字兜底（仍失败 `NO_FIGURE`）；494 裁剪 `panMode` 触摸穿透（真机用竖长图验）；495 `normalizeMath` 先护已有公式再包裸环境；原题只走 `w.origin`，avoid 只装已入卷变式题。
- **教材/UI/其他**：418 绑定教材注入正文，OCR 缺席≠PDF 无目录；453 家长看板只认 `realname.js` 真名；龙珠是前端预孵化态，不进物种表；463/464 用户文案「龙珠」但底层 dew 不变；487/488 笔记自定义科目合法保留；489 手写图片只存 localStorage 不进聊天附件；485/486 家庭卡用相对路径 `family-cards/`；486 联网判意图不判关键词。
- **短信**：凭证只写 `/home/ubuntu/hl-platform/.env`，禁入仓库/记忆；验证码账号 `hasPassword=false` 登录后引导设密码，`hl_pw_setup_done_<uid>` 幂等。
