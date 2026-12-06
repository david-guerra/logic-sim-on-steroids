#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createServer } from "./tools";

const view = new URL("./index.html", import.meta.url);

serveStdio(() => createServer(() => readFile(view, "utf8")));
