# ai-assistant-by-pi
基于 Pi Agent Core 的政务智能客服本地 Demo。在 http://127.0.0.1:5173/ 试问 **社保卡丢了怎么补办？**

默认查询北京。北京补办、北京解挂、上海补办、上海损坏换卡四条指南均为模拟样例，未核验官方政策或链接。请只用虚构问题，问答原文会存入本地 MySQL。

## Windows PowerShell

验证环境为 Node.js 22.20、npm 11 和 MySQL 8.0。命令在仓库根目录执行。若本次演示的 3100、5173 已在监听，可直接打开页面。

1. 运行 `npm ci`。准备本地 MySQL 专用账号，初始化需要在 pi_demo 和 pi_demo_test 上具备 CREATE、REFERENCES、SELECT、INSERT、UPDATE 权限。日常使用只需 SELECT、INSERT。已有同名业务库时请另用独立实例。

2. 用 `notepad .env` 在根目录配置实际账号和密码。已有配置请勿覆盖。

```dotenv
DB_PORT=3306
DB_USER=pi_local
DB_PASSWORD=
```

连接地址固定为 127.0.0.1。如遇 PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED，添加 DB_PUBLIC_KEY 指向本机该实例可信的 public_key.pem，例如 `DB_PUBLIC_KEY="C:/ProgramData/MySQL/MySQL Server 8.0/Data/public_key.pem"`。不要填写私钥。不要分享 .env、.local 或把密钥放入 VITE_ 变量。

本工作区已在 .local/mysql 单独初始化一个回环地址实例，使用端口 33319 和该实例自己的 root 账号，随机密码保存在被忽略的 .env。未注册为系统服务。机器重启后如继续使用它，确认端口空闲后运行以下命令。自行安装的 MySQL 可跳过。

```powershell
$data = (Resolve-Path .local/mysql).Path
Start-Process mysqld -WindowStyle Hidden -ArgumentList "--no-defaults --bind-address=127.0.0.1 --mysqlx=OFF --port=33319 `"--datadir=$data`""
```

3. 先按下方“真实模型配置”设置模型服务，再在第一个终端初始化并启动后端。server/seed.ts 对两个库执行 server/schema.sql，再按 ID 写入 server/guides.json。重复运行更新同 ID 样例，保留已有会话。

```powershell
npm run db:init
npm run api
```

4. 第二个终端运行 `npm run dev`。Vue 通过 Vite 将 /api 请求转发到 Fastify，浏览器没有数据库凭据。

## 请求与追踪

```powershell
$body = @{question='社保卡丢了怎么补办？'} | ConvertTo-Json
$r = Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3100/api/chat -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body))
$r | ConvertTo-Json -Depth 5
Select-String -Path .local/trace.jsonl -SimpleMatch $r.traceId
```

每次问答只注册 searchKnowledge。工具按原问题查询 knowledge，地区和关键词必须匹配同一条指南。未识别的问法、多个地区或额外事项可能被保守拒答。模型只选条目 ID，后端只从本次命中结果提取原文和来源。无匹配时返回查不到和空来源，服务或模型调用失败返回 503。

每次成功问答建立独立会话，sessions.id 等于 traceId，messages 保存两条消息。每次请求写一行 JSONL，含版本、时间、HTTP 状态、总耗时、工具名、命中 ID、工具耗时和成功标记。错误可查响应头 x-trace-id。日志不写问题、答案、原始参数、异常文本或密钥。

## 回归

先初始化数据库。测试读取 .env，固定使用 Pi fauxProvider，走实际 Agent 循环和 Fastify inject，独立使用 pi_demo_test。无需启动网页和 API，不调用 Judge。

```powershell
npm test
npm run eval
npm run build
Get-Content reports/local/eval.json -Raw -Encoding UTF8 | ConvertFrom-Json | Select-Object numTotalTests,numPassedTests,numFailedTests
```

- evals/search.test.ts 检查检索、伪造引用和错误日志。evals/golden.json 与 evals/chat.test.ts 定义黄金题和断言，覆盖来源、地区、无依据拒答、审批、链接和工具调用。
- npm run eval 用 Vitest JSON reporter 输出逐题结果到 reports/local/eval.json。评测 trace 在 .local/eval.jsonl。测试会话和日志随运行追加。
- package-lock.json 锁定 @earendil-works/pi-agent-core 和 pi-ai 1.10.0、Vitest 5.1.2、vitest-evals 0.19.0。@vitest-evals/harness-pi-ai 0.19.0 声明依赖旧命名空间 @mariozechner 的 Pi >=0.67 且 <1，因此仅在测试中用 createHarness 包装接口请求。

## 真实模型配置

在仓库根目录打开管理员 PowerShell，执行下列脚本并按提示输入兼容 OpenAI Chat Completions 的地址和密钥。Windows 系统级变量可被本机其他用户读取，只在可信机器上使用。

```powershell
.\Set-KingdonLlm.ps1
```

脚本写入并验证 KINGDON_LLM_BASE_URL 和 KINGDON_LLM_API_KEY。不要把密钥放进命令行、前端或版本库。完全退出旧终端和启动它的 IDE，重新打开普通 PowerShell，运行 `npm run api`。系统变量优先于 .env 中的同名值。可在模型配置面板确认来源为“环境变量”。

网页和 API 固定使用 live 模式，默认模型为 Qwen4-35B-A3B-FP8，可用 PI_MODEL 指定其他模型。旧的 PI_MODE 设置不再生效。问题和命中的模拟指南会发送到配置的端点。远程端点缺少密钥时后端启动报错。固定模型响应仅供自动化测试使用。

两项均未配置时沿用 PI_BASE_URL、PI_API_KEY 或 OPENAI_BASE_URL、OPENAI_API_KEY。只设置 KINGDON 地址时不复用其他服务的密钥。只设置 KINGDON 密钥或地址格式无效时启动报错，以免把密钥发送到错误端点。
