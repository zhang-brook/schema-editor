# 在 npm 上发布 app/cli 包

```bash
# 登录
# generate token: https://www.npmjs.com/settings/coder-xiaomo/tokens/
# token 有效期最长 90 天，超出后需要重新获取
npm config set //registry.npmjs.org/:_authToken=<npm_xxxx>

# 清除本地 auth token
npm config delete //registry.npmjs.org/:_authToken

# 查看当前登录账号
npm whoami --registry=https://registry.npmjs.org/

# 发布
npm publish ./app/cli --registry=https://registry.npmjs.org/
npm stage publish ./app/cli --registry=https://registry.npmjs.org/
# npm publish 直接上线，npm stage publish 只交到暂存区，等你人工批准才上线

# 查看已发布版本
# 列出 schema-editor-cli 这个包所有的 dist-tag（分发标签）以及每个标签当前指向的版本号
npm dist-tag ls schema-editor-cli

# 删除已发布版本
# 绕过 2FA 的 granular access token 不能删包
npm unpublish schema-editor-cli@<version> --registry=https://registry.npmjs.org/
# npm unpublish schema-editor-cli@0.0.0-stage --registry=https://registry.npmjs.org/ --force
# 然后复制打印的 https://www.npmjs.com/auth/cli/xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx 格式链接到浏览器完成 2FA 验证
```
