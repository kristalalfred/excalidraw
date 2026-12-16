export type ToolOutput = {
  text?: string;
  /** a PNG, in base64 */
  image?: string;
  /** takes the tab to another page, once the answer is sent */
  leave?: () => unknown;
};

export type ToolHandler = (input: any) => Promise<ToolOutput | string>;

export type ToolHandlers = Record<string, ToolHandler>;

/** What Claude can do and know on the page the tab is on. */
export type DoPage = {
  handlers: ToolHandlers;
  getContext: () => string;
};
