# inYue

inYue 是一款个人音乐应用，可以管理自己的曲库、创建歌单和播放音乐。

- **跨平台**：支持 Web 和 Android App。
- **离线访问**：断网时也能打开离线曲库，播放已保存的歌曲。

[访问官网](https://inyue.tingyuan.nz)

## Web 发布

生产 D1 有待应用的迁移时，先执行 `npx wrangler d1 migrations apply DB --config wrangler.jsonc --env production --remote`，再运行 `npm run deploy`。发布脚本会检查生产数据库的迁移记录。

本地运行 `npm run build && npm test` 可验证登录、曲库、签名媒体和 D1 迁移。测试使用隔离的本地存储。

## Android 安装包

- `npm run build:android` 生成可独立安装的 `android/app/build/outputs/apk/debug/app-debug.apk`，连接正式环境。
- `npm run android` 将热重载版安装到已连接的设备，产物在 `temp/android-live-reload/outputs/apk/debug/`，启动时需要电脑上的 Nuxt 开发服务。
