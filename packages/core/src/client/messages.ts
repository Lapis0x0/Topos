import type { Messages } from './i18n.ts'

/** Core's user-visible text. */
export const coreMessages: Messages = {
  en: {
    'core.files.title': 'Files',
    'core.files.empty': 'This vault is empty.',
    'core.tabs.close': 'Close {name}',
    'core.empty.title': 'Open a file from the sidebar.',
    'core.view.none': 'No view can show this file.',
    'core.view.crashed': 'This view stopped working: {message}',
    'core.placeholder.unsupported': 'Topos cannot show this kind of file yet. The file is unchanged.',
    'core.connection.connecting': 'Connecting to Topos…',
    'core.connection.unauthorized': 'The access token was rejected.',
    'core.token.title': 'Sign in to Topos',
    'core.token.label': 'Access token',
    'core.token.submit': 'Continue',
  },
  zh: {
    'core.files.title': '文件',
    'core.files.empty': '这个库还是空的。',
    'core.tabs.close': '关闭 {name}',
    'core.empty.title': '从侧栏打开一个文件。',
    'core.view.none': '没有可以显示这个文件的视图。',
    'core.view.crashed': '这个视图出错了：{message}',
    'core.placeholder.unsupported': 'Topos 暂时无法显示这类文件，文件本身没有被改动。',
    'core.connection.connecting': '正在连接 Topos…',
    'core.connection.unauthorized': '访问令牌无效。',
    'core.token.title': '登录 Topos',
    'core.token.label': '访问令牌',
    'core.token.submit': '继续',
  },
}
