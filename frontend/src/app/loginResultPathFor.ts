export function loginResultPathFor(result: "failed" | "cancelled", returnTo: string | undefined): string {
  return `/login?${new URLSearchParams({ returnTo: returnTo ?? "/", login: result })}`;
}
