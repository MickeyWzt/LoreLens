import type { TFunction } from 'i18next';
import type { DecipherResult } from '../types';

export const guide = [
  { key: 'hall', image: '/guide/tiantan.jpg', points: [[48, 39], [63, 62]],
    source: 'https://gygl.beijing.gov.cn/whgy/whgy_wsgc/201912/t20191206_885769.html' },
  { key: 'pagoda', image: '/guide/beihai.jpg', points: [[49, 30], [22, 57]],
    source: 'https://wwj.beijing.gov.cn/bjww/resource/cms/article/bjww_362762/10864876/2020091610092633177.pdf#page=87' },
] as const;

export function readGuide(index: number, t: TFunction): DecipherResult {
  const item = guide[index];
  const phrase = (field: string) => t(`${item.key}.${field}`);
  return {
    title: phrase('title'), essence: phrase('essence'), mirrorInsight: phrase('comparison'),
    philosophy: phrase('story'), quickAction: phrase('look'), certainty: 'identified',
    clues: item.points.map(([x, y], i) => ({ label: phrase('label' + i), detail: phrase('detail' + i), x, y })),
  };
}
