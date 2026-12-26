export interface AppBrandConfig {
  id: string;
  name: string;
  shortName: string;
  subtitle: string;
  version: string;
  repoUrl: string;
  accentHex: string;
  accentHoverHex: string;
  storageDbName: string;
  storageKeyPrefix: string;
}

/**
 * 全局唯一品牌与应用配置
 * 修改此处即可无痛重命名项目名称、版本与持久化命名空间
 */
export const APP_CONFIG: AppBrandConfig = {
  id: 'orange-music',
  name: 'Orange Music',
  shortName: 'Orange',
  subtitle: 'Piano Studio',
  version: 'v1.0.10',
  repoUrl: 'https://github.com/zmh-zmm/orange-music',
  accentHex: '#FF6B2C',
  accentHoverHex: '#FF814C',
  storageDbName: 'orange-music-studio-db',
  storageKeyPrefix: 'orange_music_',
};

export function resolvePublicDocUrl(path: string): string {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
  const normalized = path.replace(/^\/+/, '');
  return `${base}/${normalized}`;
}
