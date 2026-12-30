<div align="center">

# Antigravity Wallpaper

**专为 Windows 版 Antigravity 打造的零入侵实时上下文与多模型额度状态条（支持独立纯状态条模式）、动态壁纸、Wallpaper Engine 场景壁纸与全天候切换、浅色/深色自适应磨砂玻璃主题及可选 DIY 开机动画伴侣。**

[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-0078D6?style=flat-square&logo=windows)](#环境要求)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A5%2022.0-339933?style=flat-square&logo=node.js)](#环境要求)
[![WE Scene](https://img.shields.io/badge/Wallpaper%20Engine-视频%20%7C%20网页%20%7C%20场景全支持-8B5CF6?style=flat-square)](#-核心差异化亮点突破支持-wallpaper-engine-场景壁纸与全天候切换)
[![Dependencies](https://img.shields.io/badge/Dependencies-零外部依赖-6366F1?style=flat-square)](#核心特点)
[![License](https://img.shields.io/badge/License-MIT-F59E0B?style=flat-square)](LICENSE)

[English](README.md) | **简体中文**

<br/>

<img src="docs/assets/demo.webp" alt="Antigravity Wallpaper 实机动态演示" width="100%"/>

*实机演示：悬浮毛玻璃面板实时拉动柔光/模糊滑块 + Wallpaper Engine 场景壁纸「清晨 / 黄昏 / 夜晚」一键无缝切换*

</div>

---

## 实机效果一览

| 浅色柔光磨砂模式 | 深色曜石磨砂模式（`v1.1` 新增） |
| :---: | :---: |
| ![Antigravity 浅色磨砂动态壁纸主界面](docs/assets/hero-preview.webp) | ![Antigravity 深色磨砂动态壁纸主界面](docs/assets/dark-preview.webp) |
| 通透侧边栏 + 浅白柔光磨砂输入框，融合明亮动态壁纸 | 自动跟随深色主题切换暗色玻璃遮罩与深色控件，文字清晰通透 |

| 悬浮毛玻璃面板与实时微调 | 场景壁纸库与全天候昼夜切换 |
| :---: | :---: |
| ![悬浮毛玻璃控制面板](docs/assets/panel-glass.webp) | ![场景壁纸与全天候多时段切换](docs/assets/scene-timevar.webp) |
| 实时拖动柔光、侧边栏、输入框、底色与模糊滑块，内置 18+ 过滤与单张隐藏 | 直连 Steam 创意工坊场景壁纸，支持一键转换入库与 **自动 / 清晨 / 白天 / 黄昏 / 夜晚** 实时切换 |

---

## 核心特点

`antigravity-wallpaper` 可以为 **Antigravity** 带来流畅的动态视频/网页壁纸、实时可调的浅色磨砂玻璃界面、Steam **Wallpaper Engine** 创意工坊联动，以及可选的自定义冷启动并行开机动画——**全程不修改 `app.asar`，不改动 Antigravity 本体任何文件**。

- **零入侵、随时可还原**：通过仅监听本机的 Chrome DevTools Protocol (CDP) 热注入界面样式与悬浮控制台；Antigravity 版本升级不会炸环境，运行一条还原脚本即可完全恢复原版快捷方式。
- **零外部 npm 依赖**：完全基于 Node.js 22+ 原生能力（内置 `WebSocket`、`http`、`crypto`）与 Windows PowerShell/WPF，下载即用，无需 `npm install`。
- **自动守护退出**：内置进程看门狗，关闭 `Antigravity.exe` 后本地服务会自动干净退出，不留后台残留进程。

---

## 🌟 核心差异化亮点：突破支持 Wallpaper Engine 场景壁纸与全天候切换

市面上绝大多数 IDE / 应用背景美化工具只支持静态图片或普通 `.mp4` 视频，**完全无法使用 Wallpaper Engine 的「场景（Scene / `.pkg`）」壁纸**——而创意工坊里最精致的二次元动态立绘、2.5D 视差和氛围风景，绝大多数恰恰都是场景类型。

**`antigravity-wallpaper` 专门打通了完整的场景壁纸自动化管线：**

| 特色能力 | 实际体验与技术细节 |
| :--- | :--- |
| **一键场景转无缝循环 MP4** | 启动独立场景预览窗（**绝不改动你的桌面壁纸**），智能等待大体积场景材质加载去黑屏，通过 GPU `ddagrab`（自动回退 `gdigrab`）抓帧并用 FFmpeg `xfade` 做首尾渐变衔接，生成肉眼几乎察觉不到接缝的循环视频。 |
| **自动继承配置 + 纯净无字去 HUD** | 自动读取你在 Wallpaper Engine 里保存过的自定义偏好、关闭入场提示弹窗；勾选「纯净无字」即可自动隐藏 **时钟 / 日期 / FPS / 音频条 / 水印**，只留下最干净的画面。 |
| **原生 `.pkg` 多时段无损直出（约 3 秒）** | 遇到内置多时段视频的昼夜场景时，直接解析 `scene.pkg` **无损直出原版 60fps 清晨 / 白天 / 黄昏 / 夜晚视频包**，全程甚至无需弹出录制窗口。 |
| **全天候随时间自动切换** | 入库后的多时段壁纸会根据系统当前时间自动在 **清晨 / 白天 / 黄昏 / 夜晚** 之间切换，同时在面板顶部提供一键切换栏（`自动 / 清晨 / 白天 / 黄昏 / 夜晚`），随时手动定格喜欢的氛围。 |

> 想启用场景壁纸一键转换？一行命令安装 FFmpeg 即可：
> ```powershell
> winget install Gyan.FFmpeg
> ```
> *（或者直接把绿色版 `ffmpeg.exe` 与 `ffprobe.exe` 放入项目下的 `tools/` 文件夹即可自动识别。）*

---

## 主要功能

| 模块 | 功能亮点 |
| :--- | :--- |
| **浅色 / 深色自适应磨砂面板与智能护眼** | 实时自动跟随 Antigravity 及系统浅色/深色主题秒级切换（也支持手动 **自动 / 浅色 / 深色**），内置 **通透 / 均衡 / 护眼** 一键观感预设与可选 **智能护眼**（纯本地离屏画布分析画面复杂度与明暗反差，遇到高饱和/细节密集的花壁纸自动轻度柔和正文区且绝不糊化壁纸，手动拖动滑块即接管），并支持实时调节 **柔光遮罩**、**侧边栏蒙版**、**输入框通透**、**毛玻璃模糊**、**背景柔焦**、**浮层/代码底色**、**亮度** 与 **饱和度**。 |
| **本地自定义壁纸** | 支持 `.mp4`、`.webm`、`.mov`、`.m4v`、`.gif`、`.png`、`.jpg`、`.jpeg`、`.webp`，拖入 `custom-wallpapers/` 即可通过 HTTP Range 流式无缝循环播放。 |
| **Wallpaper Engine 智能联动** | 跨盘符自动扫描全部 Steam 库（支持新旧 `libraryfolders.vdf`），**默认仅显示当前登录 Steam 账号已订阅的壁纸**（自动过滤其他账号残留、取消订阅孤儿目录与残缺场景，并自动从 WE 配置补回本机常用壁纸），支持面板切换 **当前账号 / 本机已安装 / 仅自定义**、内置 18+ 过滤，以及独立的 **「已隐藏」** 栏支持单张精准恢复。 |
| **场景壁纸录制与分时段切换** | 支持将 Wallpaper Engine 的交互式 **场景（Scene）壁纸** 一键转为无缝循环 `.mp4`（自动去 HUD、FFmpeg 无缝衔接）；支持含昼夜/时段属性的场景自动提取 **清晨 / 白天 / 黄昏 / 夜晚** 多时段素材并随真实时间自动切换；内置录制中断二次确认与全链路零垃圾自动清理。 |
| **自适应上下文与额度状态条（支持独立极简模式）** | 紧贴输入框正上方的 `25px` 纤薄全圆角（`9999px`）状态条：平时全透明融入壁纸与官方落雪特效，悬停时渐现轻透磨砂玻璃并展开同源磨砂详情浮窗，同时由浮窗统一进入壁纸面板并默认收纳右下角冗余按钮。**支持「纯状态条模式（极简原生）」**——喜欢原生界面、不需要壁纸的用户可在安装时或设置中一键切换，彻底不加载壁纸/悬浮球且内置完整「显示设置」弹层。内置 **正文渐隐 / 水印背景（支持静止浓度滑块实时调节）/ 独立占位** 三种正文重叠模式，支持自由勾选 **对话上下文余量、Token 数值、缓存命中率、自定义总量与提醒阈值、带官方图标的当前模型名称、Gemini / Claude 官方 5h 与周限额**；内置 `agy` CLI 依赖自动探测、一键安装与浏览器续期授权。 |
| **可选 DIY 并行开机动画** | **默认关闭**，不打扰日常启动。可在面板「启动」页随时开启，自由放入自己制作的 `.mp4 / .wmv / .mov` 视频（不放视频则展示内置极简浅色星芒动画），在 Antigravity 冷启动加载期间并行播放，支持多屏与 Per-Monitor DPI v2 窗口 1:1 对齐。 |

---

## 工作原理

```text
桌面 / 开始菜单快捷方式
  └──▶ launch.vbs（无黑框静默启动包装）
         └──▶ launch.ps1（Node 22+ / 端口冲突 / 原版进程防呆检测）
                ├──▶ splash.ps1        [可选] 冷启动并行 WPF 开机动画（默认关闭）
                ├──▶ Antigravity.exe   携带仅本机参数 --remote-debugging-port=9222 启动
                └──▶ server.mjs        本地服务 127.0.0.1:17823（随主程序退出自动结束）
                       ├──▶ CDP 热注入       ──▶ Antigravity 界面（目标身份校验 + Shadow DOM 面板 + 随机 X-Agy-Token）
                       ├──▶ 白名单媒体流     ──▶ custom-wallpapers/ 与多库 Steam 创意工坊（按当前账号过滤 + Range 流）
                       └──▶ record-scene.ps1 ──▶ [可选] WE 场景壁纸转无缝循环 MP4 / 原生 .pkg 多时段包
```

---

## 环境要求

- **操作系统**：Windows 10 / Windows 11（x64）
- **运行环境**：[Node.js](https://nodejs.org/) **22.0+**（使用内置原生 `WebSocket`，自动兼容常规安装及 nvm / Volta / Scoop）
- **宿主软件**：已安装本地版 Antigravity（自动探测 `%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe` 等标准路径）
- **可选依赖**：
  - **Antigravity CLI (`agy`)**：仅在状态条需要同步 **Gemini / Claude 官方账号限额** 时需要（**对话上下文监控纯本地解析，无需此依赖**）。未安装时可在壁纸面板 **「状态条」** 页直接点击 **「一键安装 agy CLI」**，或在 PowerShell 运行 `irm https://antigravity.google/cli/install.ps1 | iex`
  - Steam **Wallpaper Engine**（仅在使用创意工坊壁纸时需要）
  - **FFmpeg**（以及 **Python 3**，用于解析 `.pkg` 多时段素材）——仅在需要将「场景壁纸」录制转为 `.mp4` 时需要

---

## 快速上手

### 方式 A：直接发给 Antigravity 让 Agent 自动安装（最省心）

如果你正在使用 Windows 版 Antigravity 桌面应用，**不需要额外安装 Antigravity CLI**，甚至电脑上没装 `git` 或 `Node.js` 也没关系——直接复制下面任意一句发给 Antigravity 聊天框即可：

- **安装完整版（动态壁纸 + 磨砂主题 + 状态条）**：
```text
帮我安装这个项目：https://github.com/memory-echo/antigravity-wallpaper
```

- **仅安装状态条（极简原生界面，不加载壁纸与悬浮球）**：
```text
帮我安装这个项目的纯状态条模式（不要壁纸）：https://github.com/memory-echo/antigravity-wallpaper
```

Agent 会自动把项目装到固定目录、处理好运行环境并无感接管你现有的 Antigravity 快捷方式（自动留备份，不新增多余图标）。装完后只需**关掉当前 Antigravity，像平时一样重新打开**即可生效；两种模式随时可在界面设置里一键热切换，无需重装。

<details>
<summary><b>🤖 给 AI Agent 的自动安装规范（请严格遵守，完整版见 <code>AGENTS.md</code>）</b></summary>

1. **确认系统**：仅支持 Windows 10/11（非 Windows 请告知用户并停止）。
2. **确认安装模式**：支持 `full`（完整版：壁纸 + 状态条）与 `usage-only`（仅状态条极简原生模式）。若用户已说明只要状态条/不要壁纸则直接用 `-Mode usage-only`；若为更新已有安装则不传 `-Mode` 保留原配置；若为全新安装且用户未指定模式，简短询问二选一后再绑定。
3. **固定持久化安装目录**：默认安装到 `%LOCALAPPDATA%\antigravity-wallpaper`（若用户另行指定则按指定路径；**切勿** clone 到临时目录或用户当前无关的项目目录）。
   - 已有 Git 检出目录用 `git pull --ff-only` 更新。已有 ZIP 安装继续用 ZIP 更新，即使现在已装 Git。
   - 首次安装可在空目录运行 `git clone` 或解压 [main 分支 ZIP](https://github.com/memory-echo/antigravity-wallpaper/archive/refs/heads/main.zip) 内的项目文件。更新时保留 `config.json`、`custom-wallpapers/`、`splash/`、`backup/`、`tools/`。
4. **确保 Node.js 22+**：若未安装或低于 v22，优先征得用户同意用 `winget install -e --id OpenJS.NodeJS.LTS` 安装；若无 `winget` 或权限受限，可下载官方 Node 22 LTS Windows x64 zip 解压到 `<安装目录>\tools\node\`（`launch.ps1` 会自动识别 `tools\node\node.exe`，免管理员权限）。
5. **无需 `npm install`**（零外部依赖）；可选运行 `npm run check` 做语法校验。
6. **无感绑定现有快捷方式（非交互、不新增多余图标）**：
   ```powershell
   # 完整版（壁纸 + 状态条）
   powershell -NoProfile -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\antigravity-wallpaper\apply-shortcut.ps1" -Mode full

   # 仅状态条（极简原生，不加载壁纸）
   powershell -NoProfile -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\antigravity-wallpaper\apply-shortcut.ps1" -Mode usage-only
   ```
   *(自动备份并更新现有的桌面 / 开始菜单 / 任务栏快捷方式；仅更新已有安装时省略 `-Mode` 以保留原模式；仅当用户明确要求单独图标时再加 `-Dedicated`。)*
7. **严禁自杀与阻塞弹窗**：安装过程中**禁止**运行 `launch.vbs`、`install-shortcut.vbs`、`launch.ps1`、`npm start`，也**禁止**结束 `Antigravity.exe` 进程。绑定完成后直接提示用户**手动关闭并重新打开 Antigravity** 即可生效。

</details>

### 方式 B：手动下载并双击安装

#### 第 1 步：确认已安装 Node.js 22+
打开 PowerShell 或命令提示符，输入：
```powershell
node -v
```
只要显示 `v22.x.x` 或更高版本即可（如果没有，前往 [nodejs.org](https://nodejs.org/) 下载安装最新 LTS 版本，或将便携版 Node 22 解压到项目的 `tools\node\` 目录）。

#### 第 2 步：下载项目
```powershell
git clone https://github.com/memory-echo/antigravity-wallpaper.git
cd antigravity-wallpaper
```
*(不熟悉 Git 也可以在仓库页面右上角点击 `Code` → `Download ZIP` 解压到固定的项目文件夹。)*

#### 第 3 步：零命令行双击上手
- **一键绑定快捷方式（推荐）**：直接双击 **`install-shortcut.vbs`**！
  - 安装向导第 1 步支持二选一：**「完整版（壁纸 + 状态条）」** 或 **「仅状态条（极简原生）」**（后续随时可在设置中一键热切换，无需重装）。
  - 第 2 步默认直接**接管你现有的 Antigravity 快捷方式**（桌面 / 开始菜单 / 任务栏固定图标，不新增多余图标，原快捷方式自动备份到 `backup/`）。绑定完成后，**关闭并像平时一样重新打开 Antigravity** 即可生效！
  - 如不希望改动原版图标，也可以在卡片中选择 **「创建独立快捷方式」**（生成桌面独立图标）。
- **只想临时尝鲜不改快捷方式**：直接双击 **`launch.vbs`**（如果正开着原版 Antigravity，会自动弹出提示卡片支持一键重启启用）。

*(习惯命令行的同学也可以运行 `powershell -ExecutionPolicy Bypass -File .\apply-shortcut.ps1 -Mode full` 或 `-Mode usage-only` 直接无感接管，并可附加 `-Dedicated` / `-ShortcutPath` 创建独立快捷方式。)*

#### 第 4 步：（可选）解锁 Wallpaper Engine 场景壁纸一键转换
如果你安装了 Steam **Wallpaper Engine**，只需一行命令安装 FFmpeg 即可解锁场景壁纸转换：
```powershell
winget install Gyan.FFmpeg
```
*(也可以直接把绿色版 `ffmpeg.exe` 与 `ffprobe.exe` 放进项目里的 `tools/` 文件夹。)* 装好后，打开面板 → 在 **「全部」** 或 **「场景」** 标签页点击带「需录制」标记的场景卡片 → 点 **「开始录制并应用」** 或 **「生成全天候壁纸」** 即可自动入库！

### 一键还原与卸载

双击 **`restore-shortcut.vbs`**，或运行 `powershell -ExecutionPolicy Bypass -File .\restore-shortcut.ps1`。如果图标被占用或备份缺失，程序会列出待还原项，保留记录供下次重试。全部还原后，先备份要保留的壁纸、开机视频及个人配置，再删除项目目录。

---

## ⚠️ 使用前注意事项（防踩坑必看）

1. **开着原版 Antigravity 也能一键衔接**：如果双击 `launch.vbs` 时你正开着未挂调试端口的原版 Antigravity，启动器会自动识别并弹出友好卡片，点一下 **「一键重启并启用壁纸」** 即可自动切换，再也不用纳闷按钮为什么没出来。
2. **关于场景壁纸录制时的预览窗（请完全放心，不是异常弹窗）**：
   - **无需提前手动开 Steam 或 Wallpaper Engine**：脚本会自动检测，如果 WE 未运行会自动帮你拉起到系统托盘（录完保留在托盘，方便后续使用）。
   - 如果该场景是内置多时段视频的 `.pkg` 壁纸，会走**约 3 秒纯后台无损直出通道，全程不弹任何窗口**。
   - 如果是实时 3D/特效渲染场景，点击录制后会**短暂弹出一个独立预览窗录制约 12～20 秒**（**绝不改动你的桌面壁纸**）。录制这十几秒期间请暂勿用其他窗口遮挡预览窗；抓帧一结束预览窗会**立刻自动关闭**，后续 MP4 无缝合成全程在后台静默完成。
3. **Antigravity 官方点「重启以应用更新」后壁纸暂时没出现**：这是正常现象——官方更新器自动重开的是不带 `--remote-debugging-port=9222` 的裸程序。只需关闭一次再像平时一样打开即可立刻恢复（若某次大版本更新顺带重置了原版快捷方式，重新运行一次 `apply-shortcut.ps1` 或双击 `install-shortcut.vbs` 即可）。
4. **DIY 开机动画默认关闭**：新用户开箱即用零启动弹窗打扰；有兴趣时在面板「开机」页自行开启即可。开启后，首次正常打开 Antigravity 会自动记录你的真实窗口位置，下次冷启动即可在单屏或多屏下精准对齐。
5. **自定义路径与端口**：如果你的 `Antigravity.exe` 或 Steam 创意工坊装在非常规位置，或本机 `9222` / `17823` 端口被其他工具占用，只需修改本机生成的 `config.json`（字段说明见 [`config.example.json`](config.example.json)）。

---

## 进阶使用说明

### 自适应上下文与官方额度状态条（`v1.4` 新增纯状态条独立模式）
输入框正上方内置了一条 `25px` 纤薄全圆角状态条，平时全透明融入壁纸与官方落雪特效、悬停渐现轻透磨砂玻璃并弹出同源磨砂详情浮窗，点击浮窗内 **「显示设置」** 即可随时调节：
- **纯状态条独立模式（极简原生）**：喜欢 Antigravity 原生界面、不需要壁纸的用户，可在双击安装向导或 Agent 安装时直接选择 **仅状态条模式（`usage-only`）**——完全不注入壁纸与悬浮面板、不扫描 Steam / 本地壁纸目录、不弹开机动画；原生适配浅色/深色主题，状态条内直接集成完整的 **「显示设置」** 面板。
- **自由开关与右下角迷你入口 + 免重启热切换**：纯状态条模式下可随时在「显示设置」顶部关闭状态条，关闭后自动在右下角收起为同款 34×34 可拖拽磨砂小图标，点击图标即刻重新打开状态条；无论处于完整壁纸版还是纯状态条版，均可在设置中**一键免重启热切换**两种模式。
- **三种正文重叠方式**：内置 **正文渐隐（默认）**、**水印背景（支持静止浓度滑块实时调节）**、**独立占位** 三档方案，兼顾通透视觉与代码阅读清晰度。
- **实时上下文监控（零外部依赖）**：按字节偏移增量读取本地 `transcript.jsonl`，精确显示当前会话实时 Token 占用、余量百分比与缓存命中率；可自由切换上下文总量上限（`自动 Gemini 512K / Claude 200K`、`200K`、`512K`、`1M` 或自定义滑块）、调节超线提醒阈值（`50K ~ 900K`）及单独开关提醒。
- **官方账号额度（Gemini / Claude）**：内置官方 Gemini 与 Claude 品牌图标，自动跟随当前对话模型单行展示 5h 与周限额；依赖官方 Antigravity CLI（`agy`），未安装时可在浮窗或面板直接点击 **一键安装 agy CLI**，并在需要时一键拉起浏览器完成登录授权。

### 添加本地自定义壁纸
打开壁纸控制面板 → 在 **「全部」** 页直接点击搜索栏右侧的 **「目录」**（即 `custom-wallpapers/`）→ 拖入喜欢的视频、GIF 或图片 → 点击 **「刷新」** 即可选用（也可在「创意工坊来源」中切换 **「仅自定义」** 单独筛看本地目录）。

### 可选「任意方式启动守护」（防汉化脚本 / 更新器绕过快捷方式）
打开壁纸面板 → 切换到 **「启动」** 标签页 → 打开 **「任意方式启动守护」** 开关（或运行 `powershell -ExecutionPolicy Bypass -File .\apply-guard.ps1 -Enable -SkipInitialRunning`）。
- 仅添加用户级 Windows 启动项（免管理员权限、绝不修改 `app.asar` 本体）。
- 当汉化脚本、自动更新或其他程序直接拉起原版 Antigravity 时，守护进程会先静默修好快捷方式，再弹出轻提示让你点一下 **「重启并启用壁纸」**；如果当下不想切，点 **「本次先不用」** 即可（本次运行绝不再打扰，下次重新打开就会自动带壁纸）。
- 在面板中关闭开关或运行 `restore-shortcut.vbs` 均会自动停止守护并移除自启项，零残留。

### DIY 并行开机动画（可选玩法）
1. 打开壁纸面板 → 切换到 **「开机」** 标签页。
2. 打开 **「启动时并行播放开机动画」** 开关（开源版本默认关闭，按需开启）。
3. 点击 **「打开开机动画文件夹」**（即 `splash/`），放入你自己的 `.mp4`、`.wmv` 或 `.mov` 视频（推荐 16:9 横屏、3～5 秒）。
   - 如果文件夹为空，启用后会展示内置的极简浅色星芒动画。
   - 可点击 **「立即预览」** 随时看效果；开机播放期间点击鼠标或按 `Esc` / `Space` 可立即跳过。
   - 首次正常启动 Antigravity 后会自动记录你的真实窗口位置（`physicalBounds`），下次冷启动即可在单屏或多屏环境下精准贴合对齐。

敏感内容过滤也适用于已转换的场景和缩略图。旧录制会从可用的创意工坊源项目补充分级。开启过滤时，来源分级无法确认的旧录制也会隐藏。

### 配置文件（`config.json`）
首次调整设置时会自动生成本机 `config.json`（不纳入 Git 版本控制）。所有配置项可参考 [`config.example.json`](config.example.json)，支持以下高级自定义项：
- `appMode`：`full`（完整版：动态壁纸 + 状态条）或 `usage-only`（仅状态条极简原生模式，不注入壁纸模块、不扫描壁纸库）
- `themeMode`：`auto`（自动跟随浅色/深色）、`light` 或 `dark`
- `workshopScope`：`current-account`（默认仅当前 Steam 账号订阅）、`installed`（本机有效已安装）、`custom-only`（仅自定义目录）
- `antigravityExe`：自定义 `Antigravity.exe` 路径（留空则自动探测）
- `workshopDir`：自定义 Steam 创意工坊 `431960` 目录路径（留空则自动跨盘符探测全部 Steam 库）
- `cdpPort` / `serverPort`：若本地 `9222` 或 `17823` 端口冲突，可自行修改
- `checkUpdates`：默认 `true`，在后台静默检查 GitHub Releases 并在面板顶部给出可忽略的新版本提示条；设为 `false` 可完全关闭检查
- `usageBar`：状态条完整配置对象，包含总开关（`enabled`）、是否隐藏右下角悬浮按钮（`hideFloatingButton`）、与正文重叠方式（`overlapMode`：`fade` / `watermark` / `reserved`）、水印静止浓度（`idleOpacity`）、各项内容显示开关、自定义上下文总量上限（`contextLimitK`，`0` 为自动）与提醒阈值（`contextWarnAtK`）

---

## 安全与隐私说明

- **仅限本机回环 & 严格 CDP 隔离**：本地服务（`127.0.0.1:17823`）与 Antigravity 的 CDP 端口（`--remote-debugging-address=127.0.0.1`）均严格绑定 `127.0.0.1`；注入前会校验 `/json/version` 防止误注入 Chrome / Cursor 等共用调试端口的软件，并自动拦截外部 `http/https` 内置网页与登录弹窗，绝不向外部网页注入脚本或 Token。
- **全接口每次启动随机 Token 鉴权**：`server.mjs` 每次启动都会生成 48 位随机 `X-Agy-Token`，仅通过本机 CDP 注入给 Antigravity 页面持有；除极简 `/api/health` 与 `/api/ready` 外，所有读取配置/壁纸列表、修改配置、媒体流、打开目录与录屏接口均强制校验该 Token，防止外部网页静默读取本机壁纸列表或配置。
- **白名单媒体读取 & 零垃圾残留**：所有文件接口仅放行已扫描注册的壁纸 ID，并配合跨平台大小写感知的 `isInsideDir()` 严格防范目录穿越；录制中断或异常崩溃重启均会自动清扫临时文件并限制日志体积。
- **零遥测**：不收集、不上传任何用户数据。唯一可选外连是只读查询 GitHub `releases/latest` 用于新版本提醒（每 12 小时缓存一次、断网静默跳过，可在 `config.json` 中设 `"checkUpdates": false` 彻底关闭）。

---

## 项目结构

```text
antigravity-wallpaper/
├── AGENTS.md                # AI Agent 自动安装与维护规范（支持无 Git / 无全局 Node 兜底）
├── launch.vbs               # 双击直接启动（无黑框）
├── install-shortcut.vbs     # 双击图形化一键绑定快捷方式（零命令行）
├── restore-shortcut.vbs     # 双击图形化一键还原快捷方式
├── launch.ps1               # 主启动器：环境/进程智能检测、按需拉起开屏、本地服务与 Antigravity
├── ui-dialog.ps1            # 极简纯白 WPF 弹窗组件
├── server.mjs               # 本地 HTTP 媒体/控制服务 + CDP 热注入器 + 退出看门狗
├── client-inject.js         # Shadow DOM 悬浮壁纸面板 + 浅色/深色自适应磨砂主题引擎
├── usage-bar-inject.js      # 自适应磨砂玻璃上下文与官方账号额度状态条（CDP 热注入）
├── lib/                     # 核心模块：security、steam-vdf、wallpaper-scanner、usage-status-bar
├── test/                    # 零依赖 Node.js 单元测试（`npm test`）
├── splash.ps1               # 可选 WPF 并行开机动画（Per-Monitor DPI v2 + 多屏对齐）
├── record-scene.ps1         # 可选 Wallpaper Engine 场景壁纸转无缝 MP4 / 多时段录制脚本
├── apply-shortcut.ps1       # 自动备份原快捷方式并绑定启动器（支持 GUI / CLI）
├── restore-shortcut.ps1     # 一键还原原始快捷方式（支持 GUI / CLI）
├── config.example.json      # 脱敏默认配置模板
├── custom-wallpapers/       # 本地自定义壁纸目录（媒体文件已 gitignore）
├── splash/                  # DIY 开机动画目录（视频文件已 gitignore）
└── backup/                  # 快捷方式自动备份目录（已 gitignore）
```

---

## 常见问题（FAQ）

### 为什么点完 Antigravity 右上角「重启以应用更新」后，壁纸暂时没了？
并不是插件坏了或配置丢失。Antigravity 官方更新器完成更新后，会自动直接裸启动新版 `Antigravity.exe`，**不会带上 `--remote-debugging-port=9222` 参数，也不会拉起 `server.mjs`**。只需关闭一次 Antigravity，再从你的壁纸快捷方式重新打开，壁纸与全部参数就会立刻恢复。

> **小技巧**：如果官方更新顺带把桌面默认的 `Antigravity.lnk` 重置回了原版指向，只需再运行一次 `apply-shortcut.ps1`（或双击 `install-shortcut.vbs`）；如果你希望彻底避免官方更新重置图标，也可以用 `-Dedicated` 创建一个独立快捷方式：
> ```powershell
> powershell -ExecutionPolicy Bypass -File .\apply-shortcut.ps1 -Dedicated
> ```

### 可以不要壁纸，只单独使用上下文与额度状态条吗？
完全可以！本项目内置独立的 **纯状态条模式（`usage-only`）**：
- **用 Agent 安装**：直接告诉 Antigravity「帮我安装这个项目的纯状态条模式（不要壁纸）」，Agent 会自动通过 `-Mode usage-only` 完成安装。
- **手动双击安装**：双击 `install-shortcut.vbs`，第 1 步直接选择 **「仅状态条（极简原生）」**。
- **自由开关与热切换**：纯状态条模式下完全保留 Antigravity 原生界面，可在状态条「显示设置」里随时关闭状态条（收起为右下角迷你小图标，点击再打开），以后想体验动态壁纸时也可以一键免重启热切回完整版。

### 必须安装 Wallpaper Engine 或 FFmpeg 才能用吗？
不需要，这两者都是**可选项**。即使没有安装它们，你依然可以直接把本地视频、GIF 或图片放进 `custom-wallpapers/` 使用，并享受全部浅色/深色自适应磨砂调节与可选 DIY 开机动画功能。

---

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
