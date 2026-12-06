export class RexError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = "RexError";
    this.code = code;
    this.status = status;
  }
}

export class RexDisconnected extends Error {
  constructor(message = "The Rex connection is not up.") {
    super(message);
    this.name = "RexDisconnected";
  }
}
