/** Pure message formatting, safe for client bundles (no catalogue imports). */
export type Locale = "pl" | "en";
export type Vars = Record<string, string | number>;
export type MessageTree = { [key: string]: unknown };

const PLURAL_FORMS = new Set(["zero", "one", "two", "few", "many", "other"]);

export function lookup(tree: MessageTree, key: string): unknown {
  let node: unknown = tree;
  for (const part of key.split(".")) {
    if (!node || typeof node !== "object") return undefined;
    node = (node as MessageTree)[part];
  }
  return node;
}

export function isPlural(v: unknown): v is Record<string, string> {
  return typeof v === "object" && v !== null && Object.keys(v).length > 0 && Object.keys(v).every((k) => PLURAL_FORMS.has(k));
}

function formatVar(locale: Locale, v: string | number): string {
  return typeof v === "number" ? new Intl.NumberFormat(locale).format(v) : v;
}

export function format(locale: Locale, value: unknown, key: string, vars?: Vars): string {
  let template: string;
  if (typeof value === "string") template = value;
  else if (isPlural(value)) {
    const count = Number(vars?.count ?? 0);
    const form = new Intl.PluralRules(locale).select(count);
    template = value[form] ?? value.other ?? key;
  } else return key;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => (vars && name in vars ? formatVar(locale, vars[name]!) : `{${name}}`));
}
