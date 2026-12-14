export const SUBJECT_TYPE_OPTIONS = [
  { value: "1", label: "书籍" },
  { value: "2", label: "动画" },
  { value: "3", label: "音乐" },
  { value: "4", label: "游戏" },
  { value: "6", label: "三次元" },
] as const;

export const SUBJECT_TYPE_LABEL_MAP = new Map<number, string>(
  SUBJECT_TYPE_OPTIONS.map((opt) => [Number(opt.value), opt.label]),
);

export interface SubjectSubTypeEntry {
  readonly subjectType: number;
  readonly subjectTypeLabel: string;
  readonly platform: number;
  readonly platformLabel: string;
  readonly value: string;
}

/**
 * 源自 https://raw.githubusercontent.com/bangumi/common/refs/heads/master/subject_platforms.yml
 * 按 (type, platform) 映射为 "条目类型 · 细分类型"；
 * platform = 0 对应 subject.parquet 中的 NULL（其他），音乐(3) 无细分类型为 NULL。
 */
const RAW_ENTRIES: ReadonlyArray<{
  readonly subjectType: number;
  readonly subjectTypeLabel: string;
  readonly platform: number;
  readonly platformLabel: string;
}> = [
  // 动画 (type = 2)
  { subjectType: 2, subjectTypeLabel: "动画", platform: 1, platformLabel: "TV" },
  { subjectType: 2, subjectTypeLabel: "动画", platform: 5, platformLabel: "WEB" },
  { subjectType: 2, subjectTypeLabel: "动画", platform: 2, platformLabel: "OVA" },
  { subjectType: 2, subjectTypeLabel: "动画", platform: 3, platformLabel: "剧场版" },
  { subjectType: 2, subjectTypeLabel: "动画", platform: 2006, platformLabel: "动态漫画" },
  { subjectType: 2, subjectTypeLabel: "动画", platform: 0, platformLabel: "其他" },

  // 书籍 (type = 1)
  { subjectType: 1, subjectTypeLabel: "书籍", platform: 1001, platformLabel: "漫画" },
  { subjectType: 1, subjectTypeLabel: "书籍", platform: 1002, platformLabel: "小说" },
  { subjectType: 1, subjectTypeLabel: "书籍", platform: 1003, platformLabel: "画集" },
  { subjectType: 1, subjectTypeLabel: "书籍", platform: 1004, platformLabel: "绘本" },
  { subjectType: 1, subjectTypeLabel: "书籍", platform: 1006, platformLabel: "公式书" },
  { subjectType: 1, subjectTypeLabel: "书籍", platform: 1005, platformLabel: "写真" },
  { subjectType: 1, subjectTypeLabel: "书籍", platform: 0, platformLabel: "其他" },

  // 游戏 (type = 4)
  { subjectType: 4, subjectTypeLabel: "游戏", platform: 4001, platformLabel: "游戏" },
  { subjectType: 4, subjectTypeLabel: "游戏", platform: 4003, platformLabel: "扩展包" },
  { subjectType: 4, subjectTypeLabel: "游戏", platform: 4002, platformLabel: "软件" },
  { subjectType: 4, subjectTypeLabel: "游戏", platform: 4005, platformLabel: "桌游" },
  { subjectType: 4, subjectTypeLabel: "游戏", platform: 0, platformLabel: "其他" },

  // 三次元 (type = 6)
  { subjectType: 6, subjectTypeLabel: "三次元", platform: 1, platformLabel: "日剧" },
  { subjectType: 6, subjectTypeLabel: "三次元", platform: 2, platformLabel: "欧美剧" },
  { subjectType: 6, subjectTypeLabel: "三次元", platform: 3, platformLabel: "华语剧" },
  { subjectType: 6, subjectTypeLabel: "三次元", platform: 6001, platformLabel: "电视剧" },
  { subjectType: 6, subjectTypeLabel: "三次元", platform: 6002, platformLabel: "电影" },
  { subjectType: 6, subjectTypeLabel: "三次元", platform: 6003, platformLabel: "演出" },
  { subjectType: 6, subjectTypeLabel: "三次元", platform: 6004, platformLabel: "综艺" },
  { subjectType: 6, subjectTypeLabel: "三次元", platform: 0, platformLabel: "其他" },
];

export const SUBJECT_SUB_TYPE_ENTRIES: ReadonlyArray<SubjectSubTypeEntry> = RAW_ENTRIES.map(
  (entry) => ({
    ...entry,
    value: `${entry.subjectTypeLabel} · ${entry.platformLabel}`,
  }),
);

export const SUBJECT_SUB_TYPE_GROUPS: ReadonlyArray<{
  readonly label: string;
  readonly options: ReadonlyArray<{ readonly value: string; readonly label: string }>;
}> = (["动画", "书籍", "游戏", "三次元"] as const).map((groupLabel) => ({
  label: groupLabel,
  options: SUBJECT_SUB_TYPE_ENTRIES.filter((entry) => entry.subjectTypeLabel === groupLabel).map(
    (entry) => ({
      value: entry.value,
      label: entry.value,
    }),
  ),
}));

export const SUB_TYPE_BY_VALUE: ReadonlyMap<string, SubjectSubTypeEntry> = new Map(
  SUBJECT_SUB_TYPE_ENTRIES.map((entry) => [entry.value, entry]),
);

const SUB_TYPE_BY_PAIR: ReadonlyMap<string, string> = new Map(
  SUBJECT_SUB_TYPE_ENTRIES.map((entry) => [`${entry.subjectType}:${entry.platform}`, entry.value]),
);

export function getSubjectSubTypeLabel(type: number, platform: number | null): string | null {
  return SUB_TYPE_BY_PAIR.get(`${type}:${platform ?? 0}`) ?? null;
}

export const SUB_TYPE_SQL_EXPR = [
  "CASE",
  ...SUBJECT_SUB_TYPE_ENTRIES.map((entry) =>
    entry.platform === 0
      ? `  WHEN type = ${entry.subjectType} AND (platform IS NULL OR platform = 0) THEN '${entry.value}'`
      : `  WHEN type = ${entry.subjectType} AND platform = ${entry.platform} THEN '${entry.value}'`,
  ),
  "  ELSE NULL",
  "END",
].join("\n");
