// 上游测试按「当前目录就是编辑器包根目录」读取 fixtures、docs 和 src。
process.chdir(new URL('.', import.meta.url).pathname)
