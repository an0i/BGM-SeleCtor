export type FieldType =
  | "number"
  | "string"
  | "boolean"
  | "date"
  | "string_list"
  | "tag_list";

export interface FieldDef {
  readonly type: FieldType;
  readonly label: string;
}

export const FIELDS = {
  id: { type: "number", label: "条目 ID" },
  type: { type: "number", label: "条目类型" },
  sub_type: { type: "string", label: "细分类型" },
  name: { type: "string", label: "原名" },
  name_cn: { type: "string", label: "中文名" },
  platform: { type: "number", label: "平台" },
  nsfw: { type: "boolean", label: "NSFW" },
  tags: { type: "tag_list", label: "标签" },
  meta_tags: { type: "string_list", label: "公共标签" },
  score: { type: "number", label: "评分" },
  score_1: { type: "number", label: "1 分人数" },
  score_2: { type: "number", label: "2 分人数" },
  score_3: { type: "number", label: "3 分人数" },
  score_4: { type: "number", label: "4 分人数" },
  score_5: { type: "number", label: "5 分人数" },
  score_6: { type: "number", label: "6 分人数" },
  score_7: { type: "number", label: "7 分人数" },
  score_8: { type: "number", label: "8 分人数" },
  score_9: { type: "number", label: "9 分人数" },
  score_10: { type: "number", label: "10 分人数" },
  score_total: { type: "number", label: "评分人数" },
  rank: { type: "number", label: "排名" },
  date: { type: "date", label: "日期" },
  year: { type: "number", label: "年份" },
  month: { type: "number", label: "月份" },
  favorite_wish: { type: "number", label: "想看" },
  favorite_done: { type: "number", label: "看过" },
  favorite_doing: { type: "number", label: "在看" },
  favorite_on_hold: { type: "number", label: "搁置" },
  favorite_dropped: { type: "number", label: "抛弃" },
  favorite_total: { type: "number", label: "收藏人数" },
  series: { type: "boolean", label: "系列" },
} as const satisfies Record<string, FieldDef>;

export type FieldName = keyof typeof FIELDS;

export type ScalarFieldName = {
  [K in FieldName]: (typeof FIELDS)[K]["type"] extends "string_list" | "tag_list" ? never : K;
}[FieldName];

export type NumericFieldName = {
  [K in FieldName]: (typeof FIELDS)[K]["type"] extends "number" ? K : never;
}[FieldName];

export const FIELD_NAMES = Object.keys(FIELDS) as [FieldName, ...FieldName[]];

export const SCALAR_FIELD_NAMES = FIELD_NAMES.filter(
  (name): name is ScalarFieldName =>
    FIELDS[name].type !== "string_list" && FIELDS[name].type !== "tag_list",
) as [ScalarFieldName, ...ScalarFieldName[]];

export const OPERATORS_BY_TYPE = {
  number: ["=", "!=", ">", ">=", "<", "<=", "between", "in", "not_in", "is_null", "is_not_null"],
  date: ["=", "!=", ">", ">=", "<", "<=", "between", "is_null", "is_not_null"],
  string: [
    "=",
    "!=",
    "contains",
    "not_contains",
    "starts_with",
    "ends_with",
    "in",
    "not_in",
    "is_null",
    "is_not_null",
  ],
  boolean: ["=", "!=", "is_null", "is_not_null"],
  string_list: ["has", "not_has", "has_any", "has_all", "is_empty", "is_not_empty"],
  tag_list: ["has", "not_has", "has_any", "has_all", "is_empty", "is_not_empty"],
} as const satisfies Record<FieldType, readonly string[]>;

export type OperatorForType<T extends FieldType> = (typeof OPERATORS_BY_TYPE)[T][number];
export type Operator = OperatorForType<FieldType>;
export type NumericOperator = OperatorForType<"number">;
