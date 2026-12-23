// Store names carry no article here; other languages need gender, so theirs read as complete phrases.
export const settings = {
  back: 'Back',
  groups: {
    personalize: 'Personalize',
    application: 'Application',
  },
  sections: {
    themes: {
      title: 'Themes',
      description: 'Colors, light and dark mode, fonts and text size.',
    },
    language: {
      title: 'Language',
      description: 'The language of menus, buttons and messages.',
    },
    accessibility: {
      title: 'Accessibility',
      description: 'How much the interface moves.',
    },
    security: {
      title: 'Security',
      description: 'Where passwords and SSH secrets are kept on this computer.',
    },
    updates: {
      title: 'Updates',
      description: 'The version you have and new releases.',
    },
  },
  themes: {
    mode: {
      label: 'Mode',
      light: 'Light',
      dark: 'Dark',
      system: 'Match system',
      now: { light: 'Light right now', dark: 'Dark right now' },
    },
    theme: {
      label: 'Theme',
      description: 'Every theme has a light and a dark version.',
    },
    uiFont: {
      label: 'Interface font',
      description: 'Used for menus, buttons and text.',
    },
    uiSize: {
      label: 'Interface size',
      description: 'Scales text, icons and spacing together.',
    },
    codeFont: {
      label: 'Code font',
      description: 'Used in the SQL editor and for data.',
    },
    codeSize: {
      label: 'Code and data size',
      description: 'Text in the SQL editor and data grids.',
    },
    fonts: {
      themeDefault: 'Theme default ({font})',
      notInstalled: '{font} (not installed)',
      bundled: 'Bundled',
      installed: 'Installed',
      unavailable: 'Installed fonts could not be read. The bundled fonts still work.',
    },
    size: {
      smaller: 'Smaller',
      larger: 'Larger',
      reset: 'Reset to {size}',
    },
    sample: {
      label: 'Sample',
      heading: 'Orders this week',
      text: 'Most orders were paid on the day they were placed. One is still waiting for payment.',
    },
  },
  state: {
    on: 'On',
    off: 'Off',
  },
  keychain: {
    storedIn:
      'When on, passwords and SSH secrets are stored in the {store}. When off, they are stored locally in an owner-only file.',
    notFound: 'No {store} was found. Passwords are stored in a local file only you can read.',
    lessSecure: 'Local secret storage is less secure. Enable the {store} to protect credentials with the OS.',
    stores: {
      windows: { short: 'Windows Credential Manager', long: 'Windows Credential Manager' },
      linux: { short: 'system keyring', long: 'Secret Service keyring (GNOME Keyring or KWallet)' },
      macos: { short: 'system keychain', long: 'operating system keychain' },
    },
  },
  motion: {
    label: 'Motion',
    system: 'Match system',
    reduced: 'Reduced',
    description:
      "Animations are on by default. Choose Match system to follow your operating system's reduce-motion setting, or Reduced to turn most animation off.",
  },
  updates: {
    version: 'Version {version}',
    check: 'Check for updates',
    retry: 'Retry',
    restart: 'Restart to update',
    idle: 'Bizzi DB checks for updates automatically and downloads them in the background.',
    checking: 'Checking for updates…',
    upToDate: "You're on the latest version.",
    available: 'Version {version} is available.',
    ready: 'Version {version} is downloaded. Restart to finish updating.',
    downloading: 'Downloading update…',
    downloadingPercent: 'Downloading update… {percent}%',
    installing: 'Installing update. The app will restart.',
    failure: '{reason}: {message}',
    checkFailed: "Couldn't check for updates",
    downloadFailed: "Couldn't download the update",
    installFailed: "Couldn't install the update",
  },
} as const;
