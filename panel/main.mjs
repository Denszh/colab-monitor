// Entry point inside Orca's isolated HTML frame.
import { t } from './i18n.mjs'
import { mountColabView } from './view.mjs'

const root = document.getElementById('app')

if (root && window.orca?.plugin) {
  const view = mountColabView(root, {
    api: window.orca.plugin,
    openExternal: (url) => window.orca.shell?.openExternal(url),
    initialLocale: window.orca.locale ?? 'en'
  })

  window.orca.plugin.on('colab.state', (nextState) => {
    view.setState(nextState)
  })

  window.orca.on?.('theme', () => {
    view.setLocale(window.orca.locale ?? 'en')
  })

  void window.orca.plugin
    .request('colab.getState', { locale: window.orca.locale ?? 'en' })
    .then((initial) => {
      view.setState(initial)
      if (initial.balance === null && initial.status !== 'error') {
        return window.orca.plugin
          .request('colab.refresh', { silent: false, locale: window.orca.locale ?? 'en' })
          .then((fresh) => view.setState(fresh))
      }
      return undefined
    })
} else if (root) {
  root.textContent = t('en', 'app.outsideOrca')
}
