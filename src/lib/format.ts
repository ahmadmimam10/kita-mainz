const integer = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const flexible = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 });

/** 1.271 */
export const num = (value: number) => integer.format(value);
/** 85,1 */
export const dec = (value: number) => oneDecimal.format(value);
/** 85,1 % */
export const pct = (value: number) => `${oneDecimal.format(value)} %`;
/** bis zu einer Nachkommastelle, ohne erzwungene Null */
export const flex = (value: number) => flexible.format(value);
/** +189 / −189 mit echtem Minuszeichen */
export function signed(value: number, formatter: (value: number) => string = num) {
  if (value > 0) return `+${formatter(value)}`;
  if (value < 0) return `−${formatter(Math.abs(value))}`;
  return formatter(0);
}
