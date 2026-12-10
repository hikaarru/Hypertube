import { notFound } from "@/lib/http";

/** Any other API call: 404 in JSON, whatever the method. */
const handler = () => notFound();

export { handler as GET, handler as POST, handler as PUT, handler as PATCH, handler as DELETE, handler as HEAD, handler as OPTIONS };
