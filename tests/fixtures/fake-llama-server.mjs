// Stands in for the bundled engine: same flags, key check and endpoints, canned answers.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
const args = process.argv.slice(2); const value = (flag) => args[args.indexOf(flag) + 1];
if (readFileSync(value("-m"), "utf8") === "BADGPU" && !args.includes("none")) process.exit(1);
createServer((request, response) => {
  let input = ""; request.on("data", (chunk) => { input += chunk; }); request.on("end", () => {
    const send = (status, body) => { response.writeHead(status, { "content-type": "application/json" }); response.end(JSON.stringify(body)); };
    if (request.url === "/health") return send(200, { status: "ok" });
    if (request.headers.authorization !== `Bearer ${process.env.LLAMA_API_KEY}`) return send(401, {});
    const data = JSON.parse(input);
    if (request.url === "/v1/embeddings") return send(200, { data: data.input.map((text, index) => ({ index, embedding: [text.length, 1] })).reverse() });
    const { content } = data.messages.at(-1);
    if (content === "hang") return undefined;
    if (Array.isArray(content)) return send(200, { choices: [{ message: { content: ` heard ${content[0].input_audio.data} ` } }] });
    send(200, { choices: [{ message: { content: JSON.stringify({ json: Boolean(data.response_format), thinking: data.chat_template_kwargs.enable_thinking }) } }], usage: { prompt_tokens: 3, completion_tokens: 2 } });
  });
}).listen(Number(value("--port")), value("--host"));
