# 云函数运行时使用 Nodejs24.11

这个云开发环境运行在 function_v2 后端，Nodejs16.13 和 Nodejs20.19 的 SCF 运行时在函数代码加载前就崩溃，报 `code exit unexpected`。Nodejs24.11 可正常运行并调用 wx-server-sdk 和文档数据库。

以后新增云函数首次部署时显式指定 Nodejs24.11，并把依赖安装到本地随包上传，不依赖云端自动安装。
