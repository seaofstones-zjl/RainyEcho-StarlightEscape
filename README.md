# 雨夜回声 · 星夜大道潜行逃生（RainyEcho: Starlight Escape）

一款基于 **Three.js + Electron** 的 **100% 离线** 3D 都市雨夜潜行生存射击游戏。无需任何外网 CDN 依赖，既可在浏览器直接运行（兼容 GitHub Pages），也可打包为 Windows 独立便携版桌面客户端。

---

## 游戏特色

- **9 街区 3D 雨夜都市**：`210m × 180m` 道路与 30+ 可步入 1F 沿街商铺、78m 星夜金融中心、自定义湿滑沥青涟漪 Shader 与进店避雨机制。
- **多种游玩模式**：
  - **潜行逃生（标准雨夜 / 停电噩梦）**：搜集随机分布在商铺中的 3 项关键凭证（电源保险丝、血清蓝卡、安保红卡），启动信标并守点 35 秒迎接救援直升机或末班地铁撤离；支持多周目“深入下一夜”与 `localStorage` 局外天赋。
  - **街区防线（Sandbox）**：无限备弹波次尸潮 + 击杀赚取 `CP` + `[B]` 战地战术商店。
  - **自由雨夜观光（Showcase）**：无战斗自由体验天气雨势、风向、霓虹氛围、商铺互动与多机位漫游。
- **潜行博弈与武器系统**：
  - 3 种职业（城市突击手 / 幽灵特工 / 夜行拾荒者）与 7 槽位武器（战术匕首、消音手枪、M4A1、烟雾弹、破片手雷、战术复合弩、泵动霰弹枪）。
  - 手电开关侦测差异、暴雨/惊雷掩护枪声、空酒瓶与店铺音响诱饵、撬车警报、防盗卷帘门 `[G]` 封路、幸存者救援、自适应武器工作台 `[U]`（消音/滑轮/收束器、热成像全息、UV 频闪 `[V]`）。
- **底层工程与性能**：
  - 2D 空间哈希网格碰撞与墙/卷帘门/烟雾遮挡视线检测（`assets/game/spatial_grid.js`）。
  - 预分配 TypedArray 的 2D 网格 A\* 寻路（`assets/game/navgrid.js`），动态响应卷帘门开关。
  - 双路池化点光源、距离 + 视锥双重剔除、隔帧阴影贴图、共享丧尸/特效几何体与材质释放。
  - 纯 Web Audio API 程序化合成雨声、雷暴、枪声、弹壳声与 3D 立体声丧尸低吼。

---

## 快速开始

### 1. 浏览器本地运行

> 请勿直接双击 HTML（`file://` 会被浏览器拦截 ES Module 与 `.glb` 模型加载），需通过本地 HTTP 服务器启动：

```powershell
python -m http.server 8123 --bind 127.0.0.1
```

打开浏览器访问：<http://127.0.0.1:8123/>（`index.html` 会自动跳转至 `rainy_convenience_store.html`）。

### 2. Electron 桌面端开发与打包

```powershell
# 安装依赖（仅首次需要）
npm --prefix rainy_game_app install

# 开发模式启动桌面客户端
npm --prefix rainy_game_app start

# 打包生成 Windows 便携版 EXE（输出至 rainy_game_app/dist/RainyEcho-StarlightEscape.exe）
npm --prefix rainy_game_app run build
```

---

## 操作快捷键

| 按键 | 功能 |
| --- | --- |
| `W A S D` / 方向键 | 移动 |
| `Shift` | 冲刺 |
| `C` / `Ctrl` | 蹲伏静音潜行 |
| `Space` | 跳跃 |
| 鼠标左键 / `F` | 射击 / 近战 / 投掷 |
| 轻点右键 / `Q` | 透明全息机瞄（长按或点按） |
| `R` | 换弹 |
| `1 ~ 7` / 滚轮 | 切换武器与投掷物 |
| `E` / `G` | 搜刮互动 / 拉下或升起防盗卷帘门 |
| `X` / `T` | 战术推击 / 抛空酒瓶引怪 |
| `L` / `V` | 手电开关 / UV 频闪致盲（需改装） |
| `M` / `U` / `B` | 战术大地图 / 武器改装台 / CP 商店（防线模式） |
| `ESC` / `P` | 暂停与设置菜单 |
| `F9` / `F11` | 开发者调试面板 / 全屏切换（桌面端） |

---

## 项目结构

```text
.
├── index.html                        # GitHub Pages 入口页（跳转主工程）
├── rainy_convenience_store.html      # 游戏主工程（HTML + CSS + ES Module）
├── DEVELOPER_GUIDE.md                # 详细开发文档与扩展指南
├── assets/                           # 100% 离线资源（无外网依赖）
│   ├── Soldier.glb                   # 第三人称骨骼动画模型
│   ├── viewmodel.glb                 # 第一人称 FPS 持枪手模
│   ├── game/                         # 空间网格与 A* 寻路模块
│   └── three/                        # 本地 Three.js 与插件库
└── rainy_game_app/                   # Electron 桌面客户端包装工程
    ├── main.js
    ├── package.json
    ├── package-lock.json
    └── build/                        # 应用图标（icon.ico / icon.png）
```

---

## 开发文档

如需了解坐标约定、渲染性能预算、新增职业/武器/商铺/丧尸的接入步骤，请查阅 [DEVELOPER_GUIDE.md](./DEVELOPER_GUIDE.md)。

> **分发提示**：打包生成的独立 `.exe` 较大，已通过 `.gitignore` 排除，建议通过 GitHub **Releases** 作为附件发布。开启 GitHub **Pages**（`main` 分支根目录）即可提供免安装网页试玩链接。
