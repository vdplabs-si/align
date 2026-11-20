import { describe, expect, test } from "bun:test";
import { addPaise, paise, subPaise, toPaise } from "../src/money";
import { must, mustFail } from "./helpers";

describe("money in integer minor units (paise)", () => {
	test("paise() accepts zero and positive safe integers", () => {
		expect(paise(0)).toBe(paise(0));
		expect(paise(4_350_000)).toBe(paise(4_350_000));
	});

	test("paise() throws on fractions, negatives, NaN, Infinity and unsafe integers", () => {
		for (const bad of [
			0.5,
			-1,
			Number.NaN,
			Number.POSITIVE_INFINITY,
			Number.MAX_SAFE_INTEGER + 1,
		]) {
			expect(() => paise(bad)).toThrow(RangeError);
		}
	});

	test("toPaise() returns INVALID_AMOUNT instead of throwing for untrusted input", () => {
		expect(mustFail(toPaise(10.25)).code).toBe("INVALID_AMOUNT");
		expect(mustFail(toPaise(-5)).code).toBe("INVALID_AMOUNT");
		expect(must(toPaise(1500))).toBe(paise(1500));
	});

	test("subPaise() refuses to go below zero", () => {
		expect(must(subPaise(paise(500), paise(200)))).toBe(paise(300));
		expect(mustFail(subPaise(paise(200), paise(500))).code).toBe(
			"INSUFFICIENT_FUNDS",
		);
	});

	test("addPaise() rejects results beyond the safe integer range", () => {
		expect(must(addPaise(paise(1), paise(2)))).toBe(paise(3));
		expect(
			mustFail(addPaise(paise(Number.MAX_SAFE_INTEGER), paise(1))).code,
		).toBe("INVALID_AMOUNT");
	});
});
