<div align="center">

# 掌上吾理

基于 React Native / Expo 的掌上吾理客户端

<p>
  <a href="https://github.com/TokenTeam/iwut/stargazers">
    <img alt="GitHub stars" src="https://img.shields.io/github/stars/TokenTeam/iwut?style=flat-square&logo=github">
  </a>
  <a href="https://github.com/TokenTeam/iwut/blob/main/LICENSE">
    <img alt="License" src="https://img.shields.io/github/license/TokenTeam/iwut?style=flat-square">
  </a>
  <img alt="Version" src="https://img.shields.io/github/package-json/v/TokenTeam/iwut?style=flat-square">
  <img alt="Last commit" src="https://img.shields.io/github/last-commit/TokenTeam/iwut?style=flat-square">
</p>

<p>
  <img alt="Expo" src="https://img.shields.io/badge/dynamic/json?style=flat-square&label=expo&query=%24.dependencies.expo&url=https%3A%2F%2Fraw.githubusercontent.com%2FTokenTeam%2Fiwut%2Fmain%2Fpackage.json&logo=expo&logoColor=white">
  <img alt="React Native" src="https://img.shields.io/badge/dynamic/json?style=flat-square&label=react-native&query=%24.dependencies%5B%22react-native%22%5D&url=https%3A%2F%2Fraw.githubusercontent.com%2FTokenTeam%2Fiwut%2Fmain%2Fpackage.json&logo=react&logoColor=white">
  <img alt="Bun" src="https://img.shields.io/badge/runtime-bun-black?style=flat-square&logo=bun">
</p>

</div>

## 下载

您可以访问 [官网](https://iwut.tokenteam.net) 获取最新版本。

开发者可以通过以下方式获取 Expo Dev Client：

|  平台   |                                       获取方式                                        |
| :-----: | :-----------------------------------------------------------------------------------: |
| Android | [下载最新 Dev Client APK](https://download.tokenteam.dev/iwut/latest/development.apk) |
|   iOS   |                        参考下方说明自行构建，或与开发团队联系                         |

## 开发

> 您可以访问 [Expo Docs](https://docs.expo.dev/develop/) 获取更详细的开发指引。

首次克隆或更新依赖后，您可以运行对应的准备脚本，脚本会安装依赖并安装 Agent Skills。

- macOS / Linux

  ```bash
  bash ./scripts/prepare.sh
  ```

- Windows PowerShell

  ```powershell
  .\scripts\prepare.ps1
  ```

在有 Dev Client 的前提下，运行以下命令启动 Metro 热重载：

```bash
bun run start
```

或在已安装 Xcode / Android Studio 的环境下，直接构建并在模拟器或已连接的真机中运行：

```bash
bun run ios
# 使用 --device 来选择设备
bun run ios --device

bun run android
```

提交代码前，可使用以下命令进行代码检查：

```bash
bun run check
```

您也可以通过 [`package.json`](./package.json) 中的 `scripts` 部分找到本项目已配置的命令。

> [!TIP]
> 若对原生代码、Expo 配置插件或依赖中的原生模块进行了修改，请重新构建 Dev Client 后再启动 Metro 热重载，仅执行 `bun start` 不会让这些改动生效。

## 许可

本项目基于 GNU Affero General Public License v3.0 或后续版本（AGPL-3.0-or-later）授权发布。您可以在遵守许可证条款的前提下使用、修改和再分发本项目，详情请参阅 [LICENSE](./LICENSE)。

请注意，开源许可并不意味着对「掌上吾理」及 TokenTeam 的名称、Logo、商标及其他品牌标识的授权。未经相应权利人许可，请勿以可能造成混淆的方式使用相关标识，或明示、暗示您的衍生项目与官方项目存在关联、授权或背书关系。

对于基于本项目开发或分发的第三方客户端，我们不对其功能、安全性、稳定性及隐私保护作出任何保证，亦不对其提供技术支持。在适用法律允许的范围内，我们不承担因使用第三方客户端而产生的损失或其他责任。

使用掌上吾理官方客户端及相关服务时，请参阅[用户协议](./docs/legal/USER_AGREEMENT.zh-CN.md)与[隐私政策](./docs/legal/PRIVACY_POLICY.zh-CN.md)。上述协议与政策不限制您依据开源许可证享有的权利。

## 活动

![Repobeats analytics image](https://repobeats.axiom.co/api/embed/1b080c2f466837eaa8bb39eace229f2f952a07f2.svg "Repobeats analytics image")
