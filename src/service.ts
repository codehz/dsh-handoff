import type { Context } from '@deepseek-ai/cordis'
import type { SettingsScope } from '@deepseek-ai/dsh-settings'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { createSettingsRuntime, type SettingsRuntime } from './settings-runtime.js'
import {
  HANDOFF_SETTINGS_NAMESPACE,
  HandoffSettingsSchema,
  type HandoffConfig,
  type HandoffSettings,
  type HandoffSettingsView,
} from './settings.js'

const remoteInitializers: Array<(this: HandoffSettingsService) => void> = []

/**
 * Host remote for handoff settings. The slash command remains registered from
 * `apply()`; this service only exposes the configuration wire to the browser.
 */
export class HandoffSettingsService extends TypertRemoteService {
  private readonly settingsRuntime: SettingsRuntime

  constructor(ctx: Context, config: HandoffConfig = {}) {
    super(ctx, 'handoff')
    this.settingsRuntime = createSettingsRuntime(config)
    this.attachSettings(ctx)
    for (const initialize of remoteInitializers) initialize.call(this)
  }

  /** Snapshot used by the host command path. */
  current(): HandoffSettings {
    return this.settingsRuntime.current()
  }

  describeSettings(): HandoffSettingsView {
    return this.settingsRuntime.describe()
  }

  updateSettings(next: HandoffSettings): Promise<HandoffSettingsView> {
    return this.settingsRuntime.update(next)
  }

  private attachSettings(ctx: Context): void {
    ctx.inject(['settings'], (scope) => {
      const detach = this.settingsRuntime.attach(
        (ns, schema, options) => scope.settings.register(ns, schema, options) as unknown as SettingsScope<HandoffSettings>,
      )
      scope.effect(() => detach, 'handoff: detach settings')
    })
  }
}

type RemoteMethodName = 'describeSettings' | 'updateSettings'

function remoteContext<K extends RemoteMethodName>(
  name: K,
): ClassMethodDecoratorContext<HandoffSettingsService, HandoffSettingsService[K]> {
  return {
    kind: 'method',
    name,
    static: false,
    private: false,
    access: {
      has: (value: HandoffSettingsService) => name in value,
      get: (value: HandoffSettingsService) => value[name],
    },
    addInitializer: (initializer: (this: HandoffSettingsService) => void) => {
      remoteInitializers.push(initializer)
    },
  } as unknown as ClassMethodDecoratorContext<HandoffSettingsService, HandoffSettingsService[K]>
}

Remote(HandoffSettingsService.prototype.describeSettings, remoteContext('describeSettings'))
Remote(HandoffSettingsService.prototype.updateSettings, remoteContext('updateSettings'))

export { HANDOFF_SETTINGS_NAMESPACE, HandoffSettingsSchema }
