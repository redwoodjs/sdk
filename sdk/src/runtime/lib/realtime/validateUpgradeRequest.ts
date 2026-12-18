export const validateUpgradeRequest = (
  request: Request,
): { valid: false; response: Response } | { valid: true } => {
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    return {
      valid: false,
      response: new Response("Expected WebSocket", { status: 400 }),
    };
  }

  return validateOrigin(request);
};

export const validateOrigin = (
  request: Request,
): { valid: false; response: Response } | { valid: true } => {
  const origin = request.headers.get("Origin");
  if (
    origin &&
    URL.canParse(origin) &&
    new URL(origin).origin === new URL(request.url).origin
  ) {
    return { valid: true };
  }

  return {
    valid: false,
    response: new Response("Invalid origin", { status: 403 }),
  };
};
