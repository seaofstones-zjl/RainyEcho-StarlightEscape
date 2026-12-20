# 《雨夜回声：星夜大道潜行逃生》开发文档（Developer Guide）

本文档面向需要在本项目基础上**拉取新分支、扩展玩法/职业/武器/地图/AI/桌面端功能**的开发者，记录当前代码架构、核心模块定位、坐标与渲染约定、状态机、扩展接入点以及本地验证与 Windows 桌面端打包流程。

---

## 1. 仓库与目录结构

当前仓库根目录为 `./`（以下所有命令均在仓库根目录执行）：

```text
<repo-root>/
├── index.html                        # GitHub Pages 入口页（跳转主工程）
├── README.md                         # 项目简介与快速开始
├── rainy_convenience_store.html      # 游戏主工程（9766 行单文件 HTML + CSS + ES Module）
├── DEVELOPER_GUIDE.md                # 本开发文档
├── assets/                           # 100% 离线本地资源（无外网 CDN 依赖）
│   ├── Soldier.glb                   # 第三人称角色骨骼动画模型 (Idle / Walk / Run)
│   ├── viewmodel.glb                 # 第一人称 FPS 持枪手模
│   ├── game/                         # 原生 ES Module 核心子系统（零外部依赖）
│   │   ├── spatial_grid.js           # 2D 空间哈希网格（碰撞解析 + 墙/卷帘门/烟雾遮挡 LOS）
│   │   └── navgrid.js                # 2D 网格 A* 寻路（预分配 TypedArray，支持动态卷帘门）
│   └── three/
│       ├── build/three.module.js     # Three.js 核心库
│       └── examples/jsm/             # OrbitControls / Reflector / GLTFLoader / EffectComposer 等
└── rainy_game_app/                   # Electron 33 桌面客户端包装工程
    ├── main.js                       # 本地 127.0.0.1 HTTP 静态服务 + BrowserWindow + 冒烟测试钩子
    ├── package.json                  # electron-builder 打包配置（portable x64 .exe）
    ├── build/
    │   ├── icon.ico
    │   └── icon.png
    └── dist/
        └── RainyEcho-StarlightEscape.exe
```

> **离线与本地资源原则**：游戏通过 `<script type="importmap">`（`960-967` 行）映射 `"three"` 和 `"three/addons/"` 到 `./assets/three/...`，`rainy_game_app/main.js` 通过内置 HTTP 服务（绑定 `127.0.0.1` 随机端口）加载所有本地资源。新增贴图、模型、音频或第三方库时，**必须放入 `./assets/` 并使用相对路径引用**，禁止依赖在线 CDN。

---

## 2. 技术栈与渲染管线

- **渲染引擎**：Three.js ES Module + `EffectComposer` -> `RenderPass` -> `UnrealBloomPass`（半分辨率 `0.5x` 辉光）-> `OutputPass`（ACES Filmic 色调映射）。
- **像素比与阴影**：
  - `renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25))`
  - 阴影贴图采用 `PCFSoftShadowMap`，关闭每帧自动更新（`renderer.shadowMap.autoUpdate = false`），在 `animate()` 中以隔帧方式按需刷新（`renderer.shadowMap.needsUpdate = (animFrameIdx & 1) === 0`），`moonLight` 阴影视锥每 `6m` 量化跟随玩家位置。
- **地面倒影**：`roadReflector`（`Reflector`，`206 × 176`），默认关闭（走高效湿滑沥青涟漪 Shader 反射），可由 `#btn-mirror` 或暂停菜单设置开关手动切换（状态持久化于 `localStorage` 键 `'rainy_echo_settings_v1'`）。
- **显存与射线优化**：
  - 丧尸与临时特效（酸液池、烟雾、手雷、酒瓶）统一使用共享几何体与静态材质（`ZOMBIE_GEO` / `ZOMBIE_SHARED_MAT` / `FX_GEO`），销毁或流式回收时通过 `cleanupZombie()` / `disposeAcidPuddle()` / `disposeSmokeCloud()` / `disposeThrownGrenade()` 释放独立材质，避免 WebGL GPU 泄漏。
  - 子弹射击射线通过 `collectShotCandidates()` 仅筛选前向视锥内可见节点与闭合卷帘门（并设置 `fpsRaycaster.far`），消除霰弹枪 6 次全城递归 Raycast 卡顿。
- **产品化界面与暂停**：
  - 正式游玩（`body.mode-play`）隐藏原调试面板与机位栏，保留右上角轻量胶囊 `#top-right-bar`（模式徽章 / FPS / 暂停按钮）；按 **`ESC` / `P`** 打开真正冻结物理、AI、计时与耗电的 `#pause-modal` 设置弹窗；游玩中按 **`F9`** 可临时展开开发者调试面板。
  - 主菜单提供独立 **自由雨夜观光模式（`showcase`）**（`body.mode-showcase`），用于天气/灯光/多机位漫游与商铺互动体验。
- **桌面外壳**：Electron `^33.2.1` + `electron-builder` `^25.1.8`（禁用 `nodeIntegration`、开启 `contextIsolation`、自动批准 `pointerLock` / `fullscreen` 权限、`F11` 全屏切换）。

---

## 3. 主文件模块索引（`rainy_convenience_store.html`）

主游戏逻辑集中在 [rainy_convenience_store.html](./rainy_convenience_store.html)（共 `7914` 行），按区域划分如下：

| 行号范围 | 模块 | 核心职责与关键标识 |
| --- | --- | --- |
| `1 ~ 1025` | **CSS 样式层** | HUD、状态条、武器栏（`#weapon-bar`）、标题/结算弹窗、暂停弹窗（`#pause-modal`）、战术大地图（`#tactical-map-modal`）、CP 商店、工作台（`#workbench-modal`）、`mode-play`/`mode-showcase` 模式隔离样式 |
| `1027 ~ 1034` | **ImportMap** | 将 `three`、`three/addons/` 映射至本地 `./assets/three/...` |
| `1036 ~ 1344` | **HTML DOM 层** | Canvas 挂载点、`#top-right-bar`、`#mission-hud`（含 `84×84` `#sonar-canvas`）、`#stealth-hud`、`#combat-hud`、`#ammo-hud`、`#nav-waypoint`、`#title-screen`（职业 `#class-pills`、天赋 `#perk-pills`、观光 `#start-showcase`）、`#pause-modal`、`#error-overlay` |
| `1377 ~ 1427` | **渲染器与后处理** | `renderer`、`scene`、`camera`、`playerFlashlight`、`controls`（OrbitControls）、`composer` / `bloomPass` |
| `1428 ~ 1594` | **程序化贴图生成** | 使用 Canvas 2D 动态生成店铺门头、摩天大楼玻璃幕墙、条纹雨棚等 `THREE.CanvasTexture` |
| `1595 ~ 1775` | **池化灯光与视锥剔除** | `pooledStreetLights`（4 盏）、`pooledShopLights`（6 盏）、`registerStreetLight()`、`registerShopLight()`、`registerCullNode()`、`updateCityLightPool()` |
| `1776 ~ 2884` | **9 街区 3D 城市构建** | `210m × 180m` 道路、`colliders`、防雨屋檐区 `indoorRoofZones`、玻璃门 `storefrontDoors`、模块化沿街 1F 可步入商铺与 78m 星夜金融中心 |
| `2885 ~ 3060` | **街道道具与交互物** | 自动贩卖机、自行车、停放车辆 `parkedCars`（可撬后备箱/触发 42m 警报）、防盗卷帘门 `shopShutters` |
| `3061 ~ 3470` | **角色、持枪与空间网格/寻路** | 程序化枪械 + `GLTFLoader` 加载 `./assets/Soldier.glb` 与 `./assets/viewmodel.glb`、骨骼蹲伏弯折 `crouchBones`、`SpatialColliderGrid` / `CityNavGrid` 初始化与 `resolvePlayerCollisions()` |
| `3471 ~ 3523` | **全地图暴雨系统** | 全图雨幕（`MAP_RAIN`）+ 玩家周边加密雨滴（`NEAR_RAIN`），通过 `isInsideCoveredShop()` 实现进店避雨 |
| `3524 ~ 3717` | **Web Audio 合成音效** | 枪声/消音枪声/霰弹泵动上膛/复合弩弦响/装弹/雷暴/脚步/汽车警报、`playSpatialZombieGroan()` 3D 立体声平移 |
| `3718 ~ 4180` | **武器库、职业、全局状态与共享材质** | `weaponDefs`、`weaponOrder`、`classLoadouts`、`grantClassAmmo()`、`state`、HUD 更新、`applyPlayerDamage()`、局外档案与天赋、`ZOMBIE_GEO` / `ZOMBIE_SHARED_MAT` / `FX_GEO` |
| `4181 ~ 4795` | **潜行、丧尸 AI 与任务系统** | `hasLineOfSight()`、`emitNoiseEvent()`、`createZombie()`、`cleanupZombie()`、动态流式刷怪与回收 `updateStealthStreaming()`、`objectivePools` / `configureObjectivesForDifficulty()` |
| `4796 ~ 5600` | **大地图、工作台、雷达与流程** | `drawTacticalMap()`、`toggleWorkbench()` / `buyWorkbenchUpgrade()`、`toggleCpShop()`、`rescueSurvivor()`、`updateSonarAndHud()`、`updateNavWaypoint()`、`startGame()`、`endGame()`、`alwaysShootableBase` |
| `5601 ~ 6876` | **战斗机制、暂停与输入控制** | `collectShotCandidates()`、`startReload()`、`fireGun()`、`applyZombieDamage()`、`useKnife()`、`shoveAttack()`、`throwBottle()`、`throwGrenade()`、`togglePause()`、`scavengeNode()`、`interactionZones`、`F9`/`ESC`/`P` 输入监听 |
| `6877 ~ 7914` | **主循环与性能遥测** | `animate()`（暂停冻结 + 最大 `dt <= 0.05`）、A* 预算寻路、AI 状态机推演、碰撞、弹道、光影裁剪、雨滴模拟、FPS/DrawCall 统计、`window.__rainyGameBooted` / `window.__perfStats()` |

---

## 4. 核心系统设计约定（改代码前必读）

### 4.1 坐标系与朝向约定
Three.js 世界坐标与屏幕/雷达方向的统一换算公式如下（**修改视角、小地图或空间音效时务必沿用此基向量**）：
- 玩家/第一人称偏航角：`state.fpYaw`
- 水平前向单位向量：`fwdX = -Math.sin(state.fpYaw)`，`fwdZ = -Math.cos(state.fpYaw)`
- 水平右向单位向量：`rightX = Math.cos(state.fpYaw)`，`rightZ = -Math.sin(state.fpYaw)`（满足 `forward × up = right`）
- 目标 `(dx, dz)` 在雷达或屏幕中的局部投影：
  - 右偏移：`localRight = dx * rightX + dz * rightZ`
  - 前偏移：`localFwd = dx * fwdX + dz * fwdZ`
  - `#nav-waypoint`、`#sonar-canvas`（小雷达）、`drawTacticalMap()`（`mapAng = -state.fpYaw`）及 `playSpatialZombieGroan()` 均基于该同一组方向定义。

### 4.2 视角与输入系统（悬停自由视角 + 指针锁定）
1. **未锁定时（悬停自由视角）**：在 `firstPerson` 模式下，即使未点击锁定鼠标，`renderer.domElement` 的 `pointermove` 也会读取 `e.clientX - lastHoverMouse.x` / `e.clientY - lastHoverMouse.y` 实时旋转视角（带 `> 160px` 跳变过滤）；进入画布或从弹窗返回时 `lastHoverMouse` 先初始化为 `null` 以避免瞬间甩头。
2. **点击锁定与射击**：左键 `pointerdown` 在未开启弹窗（`mapOpen || shopOpen || workbenchOpen`）时调用 `tryPointerLock()` 申请 360° PointerLock 并同步开火（`fireRifle()`），避免首枪被吞。
3. **机瞄防浏览器手势**：轻点鼠标右键或按住/点按 `Q` 键切换透明机瞄（支持 `pistol`、`rifle`、`crossbow`、`shotgun`）；`contextmenu` 与右键拖拽提示用于规避浏览器右键手势。

### 4.3 性能预算：池化光源 + 位置视锥双重剔除
为了防止全城 30+ 商铺/路灯同时开销 GPU，系统严格限制动态点光源和渲染节点：
- **双路池化点光源**：全图所有路灯/店灯仅以数据节点注册在 `streetLightNodes` / `shopLightNodes`，由 `assignPoolLights()` 按距离和相机前向权重排序，动态分配给固定数量的 `4` 盏路灯 `PointLight` + `6` 盏商铺灯 `PointLight`。
- **位置 + 视角裁剪 (`updateCityLightPool()`)**：
  - 每次相机移动每 0.10s 或转角超过 `0.14 rad` 触发；
  - 对注册到 `worldCullNodes` 的建筑与 `shopDetailGroups` 的室内陈设，结合平方距离、近身保底半径（`alwaysClose`）和前向视锥斜率（`projFwd` / `projSide`）控制 `.visible`（`overview` 鸟瞰模式下保留建筑轮廓不穿帮）。
- **丧尸流式生成与回收 (`updateStealthStreaming()`)**：
  - 潜行模式下对距离玩家 `> 52m`、非追击、非赏金且不在视线内的丧尸自动 `despawnZombieAt()` 释放资源；
  - 动态在玩家周边 `24m ~ 50m` 且无直视视线的巡逻点刷新，防止“贴脸刷怪”和“全城只刷在出生点”。

### 4.4 职业、武器与改造体系
- **武器定义 `weaponDefs`**（`3642` 行）：包含 `knife`、`pistol`、`rifle`、`smoke`、`frag`、`crossbow`、`shotgun` 共 7 个槽位（顺序见 `weaponOrder`）。
- **职业配置 `classLoadouts`**（`3652` 行）：
  - `assault`（城市突击手）：`['knife', 'rifle', 'shotgun', 'smoke', 'frag']`，主手 `rifle`
  - `ghost`（幽灵特工）：`['knife', 'pistol', 'crossbow', 'smoke']`，主手 `crossbow`
  - `scavenger`（夜行拾荒者）：`['knife', 'pistol', 'shotgun', 'smoke', 'frag']`，主手 `pistol`
- **弹药折算 `grantClassAmmo(rifleAmt, pistolAmt, shotgunAmt, boltAmt)`**（`3670` 行）：
  - 自动按 `nightmare`（`0.6×`）与 `scavenger`（`1.3×`）倍率缩放，并将当前职业未携带枪械的弹药自动折算至当前职业可用的枪械弹仓储备，返回 `{ r, p, s, b, text }` 供交互提示使用。
- **工作台 `[U]` 1 号改装槽自适应**：按 `state.playerClass` 动态切换为消声器（突击）、碳纤维滑轮（幽灵）、战术收束器（拾荒）。

### 4.5 游戏模式与持久化档案
- **模式区分**：
  - `stealth`（标准雨夜 `normal` / 停电噩梦 `nightmare`）：搜集随机分布在商铺中的 3 项凭证（电源保险丝、血清蓝卡、安保红卡）后前往 `星夜金融中心` 启动信标并守点撤离 35s；通关后支持“深入下一夜”（`nightCycle++` 保留装备与零件并恢复部分生命，生涯数据按增量记入）。
  - `sandbox`（街区防线）：无限备弹 + 波次尸潮 + 击杀赚取 `CP` + `[B]` 打开战术商店购买强化/EMP。
  - `showcase`（自由雨夜观光）：不刷尸潮、不受伤害，完整开放天气/风向/灯光氛围面板与多机位漫游栏。
- **玩家伤害与寻路约定**：
  - 所有玩家扣血（丧尸近战、酸液池等）统一走 `applyPlayerDamage(amount, opts)`，集中处理受击反馈与 0 HP 致死/复活判定。
  - 碰撞与视线判定委托给 `./assets/game/spatial_grid.js`（`SpatialColliderGrid`），AI 追击/搜寻绕障委托给 `./assets/game/navgrid.js`（`CityNavGrid`），卷帘门开关与重置时必须调用 `cityNavGrid.updateDynamicShutters(shopShutters, 0.36)`。
- **本地存档**：
  - 生涯进度使用 `localStorage` 键 `'rainy_echo_profile_v1'` 存储 `clears`、`bestTime`（单夜用时）、`highestWave`、`totalKills`、`perks`（`quietBoots`、`extBattery`、`tacticalMag`）及开关状态。
  - 用户设置使用 `localStorage` 键 `'rainy_echo_settings_v1'` 存储 `mouseSensitivity`、`mirrorReflector`、`showPerf`、`holdAds`（默认按住右键机瞄）、`fov`（默认 `62°`）、`headBobScale`（默认 `0.7`）。
- **视听与手感进阶约定**：
  - 停电噩梦（`nightmare` 未合闸 `substationFixed`）通过 `trackCityEmissive()` + `syncCityBlackoutEmissives()` 真正压暗全城商铺/高楼自发光，并配合 `playerFlashlight` + 半透明体积光锥 `flashlightBeam` 形成强烈潜行反差；变电站合闸后自动复电。
  - 武器快捷键按 `getAllowedWeapons()` 连续重映射为 `1 ~ N`；潜行搜刮商铺物资与撬车走 `beginScavenge()`（1.0s 可打断读条）；街头布置 6 处可射爆红色油桶（`explosiveBarrels` 支持链式殉爆）。
  - 战斗反馈含 360° 受击方向弧光 `#dmg-dir-indicator`、中心换弹环 `#reload-ring` 与投掷物 3D 抛物线预览（`throwArcLine` / `throwLandingRing`）。
  - 所有主动释放鼠标锁定统一调用 `safeExitPointerLock()`，避免与 `pointerlockchange` 自动暂停产生竞争。

---

## 5. 新分支扩展开发指南（How-To Cookbook）

以下列出拉取新功能分支时最常见的扩展接入步骤与需要同步修改的位置：

### 5.1 新增一个玩家职业（Class）
1. **UI 按钮**：在 `#class-pills`（`1121` 行附近）新增 `<button class="class-pill" data-pclass="your_class">`。
2. **武器清单**：在 `classLoadouts`（`3652` 行）注册 `{ label, weapons: [...], primary: '...' }`。
3. **职业数值与起始资源**：
   - 检查 `startGame()`（`5212` 行起）中 `state.maxHp`、`state.scrap`、`state.maxBattery`、初始弹药分支逻辑；
   - 检查 `shoveAttack()`、`noiseLevel` 噪音倍率、以及 `grantClassAmmo()`（`3670` 行）中的 `nmScale` 与 `fallback` 弹药折算规则；
   - 如需专属 1 号工作台改造，更新 `refreshWorkbenchUI()`、`buyWorkbenchUpgrade()`、`startReload()`、`fireGun()`。

### 5.2 新增一把武器或投掷物
1. **定义参数**：在 `weaponDefs` 与 `weaponOrder`（`3642-3651` 行）加入新武器键名与伤害/噪声/冷却/弹匣容量。
2. **HUD 槽位**：在 `#weapon-bar`（`1103-1111` 行）添加 `<div class="w-slot" data-wslot="your_weapon">...</div>`。
3. **状态与弹药流**：
   - 在 `state`（`3711` 行附近）增加当前弹匣与备弹字段，并在 `startGame()` 初始化、`updateAmmoHud()` 显示；
   - 在 `switchWeapon()` 控制第一人称持枪模型（`fpRig`）显隐；
   - 在 `startReload()` 与 `animate()` 换弹完成逻辑（`6980` 行附近）补充装填结算；
   - 在 `fireGun()`（`5748` 行）或 `throwGrenade()`（`5638` 行）接入射击/投掷效果，在 `keydown` 监听 `Digit8` 等快捷键。

### 5.3 新增一家可步入商铺 / 交互搜刮点 / 任务点
1. **构建 3D 商铺**：使用模块化建筑构建器（`1965` 行附近）并确保调用 `addOrientedCollider()`（留出门洞碰撞缺口）、`registerRoofZone()`（让室内不漏雨）、`registerShopLight()`（接入池化点光源）及 `registerCullNode()`（接入距离/视锥剔除）。
2. **交互热区与小地图**：
   - 在 `interactionZones`（`6438` 行起）加入 `{ x, z, r, label, action }`，潜行搜刮动作请包裹 `scavengeNode(nodeId, stealthAction, sandboxAction)` 并使用 `grantClassAmmo()` 发放弹药；
   - 如需在 `[M]` 战术地图上展示建筑轮廓和未搜刮标记，同步追加到 `mapBuildings` 与 `mapSupplies`（`4649-4670` 行）；
   - 如需将其纳入随机任务凭证点，追加到 `objectivePools.normal` / `objectivePools.nightmare`（`4575` 行附近）。

### 5.4 新增一种特殊丧尸或新游戏模式 / 剧情分支
1. **新丧尸**：在 `createZombie()`（`4133` 行）扩展新 `type` 的体型缩放、血量、移速、皮肤材质与特征部件（如荧光囊/护甲）；在 `animate()` 的丧尸 AI 循环中增加专属攻击或技能冷却逻辑，并在 `allStreetPatrolRoutes` 中分配巡逻路径。
2. **新游戏模式 / 剧情分支**：
   - 在 `#title-screen` 的 `.menu-actions` 添加启动按钮；
   - 为 `state.gameMode` 增加新分支标识，并在 `applyModeLighting()`、`updateCombatHud()`、`updateMissionHud()`、`updateSonarAndHud()`、`updateNavWaypoint()` 与 `endGame()` 中补充对应规则（注意不要破坏原有 `stealth` 与 `sandbox` 判定）。

---

## 6. 建议的 Git 分支协作规范

若准备用 Git 管理多个玩法或实验分支，建议按以下方式初始化与切分支：

```powershell
cd <repo-root>
git checkout -b feat/your-feature
# .gitignore 已默认排除 rainy_game_app/node_modules 与 rainy_game_app/dist
```

推荐分支命名规范：
- `feat/coop-ai-ally`：新增 AI 队友/同伴支线分支
- `feat/new-district-metro`：新增地铁站/地下商场地图分支
- `feat/boss-wave-mode`：新增 Boss 战/新游戏模式分支
- `refactor/split-modules`：如后续代码继续膨胀，可将 `rainy_convenience_store.html` 中的 `world`、`weapons`、`zombies`、`hud` 拆分为 `assets/game/*.js` 模块（保持纯原生 ES Module，无需额外前端构建工具，Electron 静态服务器可直接加载）

---

### 4.6 丧尸解剖建模与程序化 PBR 纹理（零显存泄漏）
- **纹理库 `ZOMBIE_TEX`**：启动时通过 Canvas 2D 一次性生成 7 套腐败人脸贴图（映射在 `phiStart = -Math.PI / 2` 的椭球颅骨，正面朝 `+Z`）与 7 套纵向褶皱破损衣物/防暴/工业护甲贴图（`makeZombieClothTex()`），消除硬横纹与全黑剪影。
- **共享几何体 `ZOMBIE_GEO` / `ZOMBIE_SHARED_MAT`**：含骨盆、腰带、收腰躯干、驼背、圆润下颌（`jawGrp` 动态张合）、双段弯曲手臂与利爪、双段弯曲腿与军靴，以及特感专属配件（防暴头盔面罩与白色反光条胸甲、尖啸者三颗脉冲声囊簇、吐酸者不对称脓疱簇、赏金暴君交叉护栅反应核心与警示肩条）。
- **阴影与材质开销控制**：仅主体部位（`chest`、`abdomen`、`skull`、`thigh`、`upperArm`）开启 `castShadow = true`，所有独立材质存入 `zObj.ownedMaterials` 并在 `cleanupZombie()` 统一 `dispose()`。

### 4.7 3D 商店内物品瞄准交互与货架飞溅物理
- **统一注册体系 `shopInteractProps`**：通过 `registerShopProp()` 在 12 家可步入商铺内布置 34 处独立 3D 可交互物品（收银机、关东煮热锅、急救盒、锂电池、弹药盒、冰柜冷饮、黑胶唱机、意式咖啡机、滚筒洗衣机、街机机台等），传入 `shop + localPos` 自动完成世界坐标转换并继承店铺朝向。
- **FPS 准星优先交互**：主循环优先对玩家 `4.2m` 内可用 `shopInteractProps` 发射 `3.4m` 中心射线（未直瞄时回退前向 `2.15m` 内物品，再回退 `interactionZones` / 幸存者 / 撤离点 / 汽车后备箱），锁定后点亮 `#crosshair.interact-ready`、显示旋转菱形标记 `shopFocusMarker` 与结构化 `#interact-prompt` 卡片（`[E]` 键帽 + 风险/效果标签）。
- **动画与物理反馈**：收银机交互后抽屉平滑弹出并触发 `14m–18m` 声响风险；黑胶唱片/洗衣机滚筒/街机屏幕按计时器联动运转；射击货架 `shelfItems`/`shelfBottles`/`spine`/`board`（`userData.isStoreGoods = true`）从复用对象池 `shopDebrisPool` 弹出彩色罐头与包装盒飞溅落地。

---

### 4.8 远处物品/室内裁剪、丧尸合批 LOD 与性能模式
- **全链路距离与视锥裁剪 (`updateCityLightPool()`)**：
  - 将啵啵茶屋（`bobaInteriorGrp`）、星夜便利店（`storeInteriorGrp`）、星夜健身房（`gymInteriorGrp`）拆入 `shopDetailGroups`（总计 `30` 组；标准模式 `54m`，性能模式 `36m`）；
  - 将全部 `shopInteractProps`（标准 `32m` / 性能 `22m`，附带一次性已拾取防复活守卫）与 `explosiveBarrels`（标准 `62m` / 性能 `44m`）接入距离 + 视锥裁剪，统计字段写入 `cullStats.visProps / totalProps`。
- **丧尸静态几何体预合并与远距 LOD**：
  - `mergeZombieGeos()`（`toNonIndexed()` 归一化后调用 `mergeGeometries` 并释放中间几何）预合并 `eyeSocketsPair`、`eyesPair`、`clawsCluster`、`screamerSacCluster`、`spitterPustuleCluster`、`riotHelmetMerged`、`bountyCoreCage` 7 组静态配件，0 显存泄漏；
  - `animate()` 对微件（`z.lodDetails`）施加带 `3m` 滞回区间的距离 LOD（标准 `22m/25m`，性能 `14m/17m`），主体与爆头/受击判定不受影响。
- **持久化性能模式 (`userSettings.perfMode`)**：暂停菜单提供一键切换按钮 `#pause-perfmode-btn`（关闭 Bloom 辉光、像素比锁 `1.0`、阴影改为每 4 帧刷新、雨滴粒子减至 `0.55×` 并收紧远处裁剪距离）。

---

## 7. 本地调试、验证与桌面端打包命令

### 7.1 嵌入式脚本快速语法检查
在提交或合并分支前，可先用 Node 校验 HTML 内嵌脚本无语法错误：

```powershell
node --input-type=commonjs -e "const fs=require('fs'),vm=require('vm');const html=fs.readFileSync('./rainy_convenience_store.html','utf8');for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){if(/importmap/i.test(m[1])||!m[2].trim())continue;const lines=m[2].split(/\r?\n/).filter(l=>!/^\s*import\s+/.test(l)).join('\n');new vm.Script(lines);console.log('Script OK chars='+m[2].length);}"
```

### 7.2 浏览器实时预览
不要直接双击打开 `file://`（浏览器会拦截 ES Module 与 `GLTFLoader` 加载 `./assets/*.glb`），请使用本地 HTTP 服务器：

```powershell
python -m http.server 8123 --bind 127.0.0.1
```

然后访问 `http://127.0.0.1:8123/rainy_convenience_store.html`。可通过浏览器控制台查看内置性能探针 `window.__perfStats()`，包含实时 DrawCalls、三角形数、几何体/纹理内存占用以及视锥剔除统计 `cull`。

### 7.3 Electron 桌面端预览、打包与冒烟测试

```powershell
# 1. 开发模式直接启动桌面客户端窗口（首次需执行 npm --prefix rainy_game_app install）
npm --prefix rainy_game_app start

# 2. 打包生成独立便携版 Windows EXE（输出到 rainy_game_app/dist/RainyEcho-StarlightEscape.exe）
# 打包前确保没有正在运行的 RainyEcho 进程占用 dist 目录
npm --prefix rainy_game_app run build

# 3. 自动化冒烟测试（启动 2.5s 后自动校验 booted / 无 #error-overlay / 点击开局 HUD 切换并退出）
$env:SMOKE_TEST_MS="2500"
Start-Process -FilePath ".\rainy_game_app\dist\RainyEcho-StarlightEscape.exe" -Wait -PassThru
```

---

## 8. 三角洲式操作手感与室内防聚集优化（2026-12）

- **右键按住开镜 + 左键同步开火**：FPS 战斗输入改为 `mousedown`（`renderer.domElement`）+ `mouseup`（`window`），修复 W3C Pointer Events 按住右键后再按左键不触发第二个 `pointerdown` 的问题，并加入 `e.buttons` 位掩码防粘键保护。
- **轻快原始视角（Raw Aim）**：PointerLock 转向移至 `document` `mousemove`，移除 `[-85, 85]` px 甩枪截断（仅保留 `> 650px` 复位毛刺过滤），`skipLockFrames` 降至 `1`，基础灵敏度提升至 `0.0031`，并放宽 `updateCityLightPool`（`yawDelta < 0.26`）与 `updateSonarAndHud`（`> 0.06` / `0.045s`）的转向重算阈值。
- **默认手感参数迁移（`schemaVer: 2`）**：默认 `fov: 74°`（`60°–95°`）、`headBobScale: 0.35`、`adsSensMul: 0.68`（暂停菜单新增独立 ADS 灵敏度滑杆）；`adsLerp` 提速至 `dt * 20`；移动速度提升为潜行 `2.75` / 行走 `4.9` / 冲刺 `9.0`（开镜倍率 `0.74`），支持蹲伏按 `Shift` 自动起身冲刺，开火/开镜即刻打断冲刺，切枪取消换弹并新增动态准星扩散。
- **`Q/E` 侧身探头与 `F` 交互**：`Q/E` 平滑侧身偏移 `±0.36m`（经 `resolvePlayerCollisions` 防穿墙）并带 `±0.135 rad` 镜头滚转与武器微倾；所有商铺物品、区域交互与 UI 提示统一重绑为 `F`。
- **室内防尸群聚集**：隔墙室内低噪事件（`baseRadius <= 18` 且无视线）按 `0.42×` 衰减，便利店门铃噪声 `11m → 5.5m`；动态刷怪增加 `26m` 密度上限（标准 `4` / 噩梦 `6`，超限禁止 `34m` 内刷新）与 `11m` 最小丧尸间距，室内低警觉时刷新间隔放缓至 `2.2s`；室外丧尸探测室内蹲伏/关灯玩家半径 `0.72×`；新增 `0.95m` 丧尸间软分离及 `investigate` 卡墙 `2.2s` 回退 `patrol` 机制。
