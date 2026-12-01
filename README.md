# 选课助手

FduNav 的课程规划插件，支持拖拽调整课程、教师选择、时间冲突检查、名额概率展示和自动连锁换班预演。

## 构建

插件依赖 FduNav 宿主源码。将宿主仓库放在插件目录的同级目录，或设置 `FDUNAV_HOST` 环境变量，然后运行：

```powershell
npm install
npm run package
```

构建结果位于 `package.zip`。发布插件时，请将它作为 GitHub Release 的同名附件上传。
