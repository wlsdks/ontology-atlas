# 代码签名政策

代码签名表明文件由谁发布，以及发布之后有没有被改动。本页说明 Ontology Atlas 的下载文件如何签名、为哪些文件签名，以及由谁批准。

## 各系统文件的签名方式

- **Windows x64**：尚未签名。[SignPath Foundation](https://signpath.org) 为开源软件免费签名，已为本项目设置好签名，2026-12-14 使用测试证书的签名已经通过。正式证书尚未签发。签发之前，安装程序仍不带签名，运行前 SmartScreen 可能会弹出警告。
- **macOS**：使用本项目自己的 Apple Developer ID 签名，并经过 Apple 公证。
- **Linux x64**：`.deb`、`.rpm` 和 AppImage 使用 Atlas 的更新密钥签名，应用在安装更新之前会核验这个签名。

正式证书签发、并有版本用它签名之后，Windows 文件适用以下内容：

> Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org)

届时，Windows 会把发布者显示为 SignPath Foundation。

## 签名范围

只为 GitHub Actions 从[公开仓库](https://github.com/wlsdks/ontology-atlas)构建的文件签名，不会以本项目的名义为第三方程序签名。Windows 签名启用后，每一次发布签名请求都由人工批准。

## 负责人

- **提交者和审阅者**：[wlsdks](https://github.com/wlsdks)。其他人提交的改动须先审阅再合并。
- **签名请求批准者**：[wlsdks](https://github.com/wlsdks)

## 隐私

Atlas 没有账号、遥测，也没有后端服务器，不会上传你的文件夹。[数据、隐私与安全](/guide/trust)列出了应用可能建立的每一个外部连接（包括可以关闭的更新检查），以及如何核验下载的文件和卸载应用。

## 报告问题

如果签名文件看起来有问题，或表现得像恶意软件，请按照 [SECURITY.md](https://github.com/wlsdks/ontology-atlas/blob/main/SECURITY.md) 报告。
