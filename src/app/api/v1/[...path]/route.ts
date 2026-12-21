import { handleApi } from "@/server/api/http";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ path: string[] }> };

const handle = async (req: Request, ctx: Ctx) => handleApi(req, (await ctx.params).path);
export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
