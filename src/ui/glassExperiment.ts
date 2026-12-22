export const glass = import.meta.env.MODE === 'demo'
  ? new URLSearchParams(location.search).get('glass') : null
export const experiment = ['on', 'dark', 'ink', 'fan'].includes(glass ?? '')
export const capsule = experiment && glass !== 'ink'
