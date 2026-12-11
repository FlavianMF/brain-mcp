import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifySignature } from "../src/sync";

const SECRET = "segredo-de-teste";
const BODY = JSON.stringify({ ref: "refs/heads/master" });
const sign = (body: string, secret = SECRET) =>
	`sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

describe("verifySignature", () => {
	it("aceita a assinatura certa", async () => {
		expect(await verifySignature(BODY, sign(BODY), SECRET)).toBe(true);
	});

	it("aceita hex em maiúsculas", async () => {
		const header = sign(BODY).replace(/[0-9a-f]{64}$/, (h) => h.toUpperCase());
		expect(await verifySignature(BODY, header, SECRET)).toBe(true);
	});

	it("recusa corpo alterado", async () => {
		expect(await verifySignature(`${BODY} `, sign(BODY), SECRET)).toBe(false);
	});

	it("recusa segredo errado", async () => {
		expect(await verifySignature(BODY, sign(BODY, "outro"), SECRET)).toBe(false);
	});

	it.each([null, "", "sha1=abc", "sha256=", "sha256=zz", `sha256=${"0".repeat(63)}`])("recusa o header %j", async (header) => {
		expect(await verifySignature(BODY, header, SECRET)).toBe(false);
	});
});
