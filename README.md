# 《末日方舟：深空巡航》 / THE ARK: DEEP SPACE CRUISE

基于科幻小说《旧日方舟：多重人格救世主》世界观打造的 3D 实时深空巡航与探索网页体验。无需下载客户端、无需注册账号，打开浏览器即可驾驶哑光灰黑色的方舟子舰穿越深空星云、巨型星环行星与陨石带，最终抵近由二十七块巨型方块构成的黑色方舟母舰。

---

## 一、本地运行

请确保本地已安装 **Node.js 18+** 与 **npm**。

```bash
# 1. 安装依赖
npm install

# 2. 启动本地开发预览服务器（默认端口 3000）
npm run dev
```

启动后在浏览器访问 `http://localhost:3000` 即可体验。

---

## 二、构建生产版本

```bash
# 类型检查
npm run lint

# 构建静态生产产物（输出到 dist/ 目录）
npm run build

# 本地预览生产构建
npm run preview
```

---

## 三、添加原创背景音乐

项目内置程序化 Web Audio 深空环境音与发动机推进声，并已预留原创配乐路径：

```text
public/audio/ark-theme.mp3
```

1. 在项目根目录新建 `public/audio/` 文件夹（如不存在）。
2. 将你的原创 MP3 音乐重命名为 `ark-theme.mp3` 并放入该目录。
3. 在游戏中点击右上角 **声音开关** 开启音频，系统会自动检测并循环播放你的原创音乐。
4. 若未放置音频文件，游戏仍会静默使用内置深空氛围合成音效正常运行，不会报错。

---

## 四、替换飞船参考图片或 3D 模型

当前方舟子舰与方舟母舰均使用程序化 Three.js 几何体与高分辨率 PBR 装甲材质生成，零外部资源依赖：

- **方舟子舰代码**：`src/engine/arkSubShip.ts`
- **方舟母舰代码**：`src/engine/arkMothership.ts`
- **程序化装甲与宇宙纹理**：`src/engine/textures.ts`

如需替换为自定义 `.glb / .gltf` 模型：
1. 将模型文件放入 `public/models/` 目录（例如 `public/models/ark-subship.glb`）。
2. 在 `src/engine/arkSubShip.ts` 中引入 `GLTFLoader`（`three/addons/loaders/GLTFLoader.js`）加载模型，并将其挂载到返回的 `group` 节点下（保持机首朝向 `-Z`、尾部发动机朝向 `+Z` 即可复用全部飞行物理与摄像机跟随逻辑）。

---

## 五、部署与分享给朋友

本项目为纯前端静态应用（无数据库、无后端接口、无第三方 API 密钥），可直接部署至任意静态托管或容器平台：

- **Google AI Studio / Cloud Run**：直接使用 AI Studio 内置部署功能发布公开访问网址，复制链接发给朋友即可打开试玩。
- **GitHub Pages / Vercel / Netlify / Cloudflare Pages**：
  1. 将仓库推送至 GitHub。
  2. 在托管平台导入该仓库，设置构建命令为 `npm run build`，输出目录为 `dist`。
  3. 部署完成后分享生成的 HTTPS 链接即可。

---

## 六、画质与性能调节

应用会根据设备类型与核心数自动选择初始画质，也可随时在主菜单右上角、飞行 HUD 顶部或暂停菜单中手动切换三档画质：

- **高画质（High）**：完整恒星层、全量 3D 陨石与星云层次、克制电影级 Bloom 辉光与高分辨率像素比（桌面端推荐）。
- **中画质（Medium）**：平衡像素比与粒子密度，适合轻薄本与主流手机。
- **低画质（Low）**：关闭后期 Bloom 并精简星尘与陨石数量，保障低配电脑与移动浏览器流畅运行。
