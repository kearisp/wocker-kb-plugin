import {describe, it, expect, beforeAll, afterAll} from "@jest/globals";
import Http from "http";
import {AddressInfo} from "net";
import {Writable} from "stream";
import {AtlassianClient} from "./AtlassianClient";


class Probe extends AtlassianClient {
    public getHeaders() {
        return this.headers();
    }

    public getHint() {
        return this.loginHint;
    }

    public failure(status: number, path: string) {
        return this.describeFailure(status, path);
    }
}

describe("AtlassianClient", () => {
    const client = new Probe({name: "work", url: "https://acme.atlassian.net/", login: "a@b.c", token: "secret"});

    it("trims trailing slashes from the base url", () => {
        expect(client.baseUrl).toBe("https://acme.atlassian.net");
    });

    it("authenticates with basic auth", async () => {
        const headers = await client.getHeaders();

        expect(headers.Authorization).toBe(`Basic ${Buffer.from("a@b.c:secret").toString("base64")}`);
        expect(headers.Accept).toBe("application/json");
    });

    it("points to the login command of the account", () => {
        expect(client.getHint()).toContain("ws kb:login work");
        expect(client.failure(401, "/x")).toContain("ws kb:login work");
    });

    it("describes common failures", () => {
        expect(client.failure(403, "/x")).toBe("Access is forbidden (403): /x");
        expect(client.failure(404, "/x")).toBe("Not found (404): /x");
        expect(client.failure(500, "/x")).toBe("Request failed with status 500: /x");
    });
});

describe("AtlassianClient over HTTP", () => {
    const requests: {url?: string; authorization?: string}[] = [];
    let server: Http.Server;
    let client: AtlassianClient;

    beforeAll(async () => {
        server = Http.createServer((req, res) => {
            requests.push({url: req.url, authorization: req.headers.authorization});

            if(req.url?.startsWith("/rest/api/3/search/jql")) {
                res.writeHead(200, {"Content-Type": "application/json"});
                res.end(JSON.stringify({issues: [{key: "PROJ-1"}], isLast: true}));
            }
            else if(req.url === "/rest/api/3/issue/PROJ-404") {
                res.writeHead(404, {"Content-Type": "application/json"});
                res.end(JSON.stringify({errorMessages: ["Issue does not exist"], errors: {}}));
            }
            else if(req.url === "/rest/api/3/issue/PROJ-401") {
                res.writeHead(401);
                res.end("unauthorized");
            }
            else if(req.url === "/wiki/x/AbC_d") {
                res.writeHead(302, {Location: "/wiki/spaces/KAN/pages/98765/Guide"});
                res.end();
            }
            else if(req.url === "/wiki/spaces/KAN/pages/98765/Guide") {
                res.writeHead(200, {"Content-Type": "text/html"});
                res.end("<html></html>");
            }
            else if(req.url === "/file") {
                res.writeHead(200, {"Content-Type": "application/octet-stream"});
                res.end("file content");
            }
            else {
                res.writeHead(500);
                res.end();
            }
        });

        await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

        client = new AtlassianClient({
            name: "work",
            url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
            login: "a@b.c",
            token: "secret"
        });
    });

    afterAll(async () => {
        await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    it("sends the query string and credentials and parses JSON", async () => {
        const result = await client.get<any>("/rest/api/3/search/jql", {
            jql: "assignee = currentUser() AND statusCategory != Done",
            fields: "key",
            maxResults: 100,
            nextPageToken: "t 2"
        });

        const request = requests[requests.length - 1],
              url = new URL(request.url!, "http://localhost");

        expect(result).toEqual({issues: [{key: "PROJ-1"}], isLast: true});
        expect(url.searchParams.get("jql")).toBe("assignee = currentUser() AND statusCategory != Done");
        expect(url.searchParams.get("fields")).toBe("key");
        expect(url.searchParams.get("maxResults")).toBe("100");
        expect(url.searchParams.get("nextPageToken")).toBe("t 2");
        expect(request.authorization).toBe(`Basic ${Buffer.from("a@b.c:secret").toString("base64")}`);
    });

    it("reports a missing issue with the server's message", async () => {
        const message = await client.get("/rest/api/3/issue/PROJ-404").then(() => "", (err) => err.message);

        expect(message).toContain("Not found (404): /rest/api/3/issue/PROJ-404");
        expect(message).toContain("Issue does not exist");
    });

    it("tells to log in again when the credentials are rejected", async () => {
        const message = await client.get("/rest/api/3/issue/PROJ-401").then(() => "", (err) => err.message);

        expect(message).toContain("(401)");
        expect(message).toContain("ws kb:login work");
    });

    it("resolves the address a redirect leads to", async () => {
        const url = await client.finalUrl("/wiki/x/AbC_d");

        expect(new URL(url).pathname).toBe("/wiki/spaces/KAN/pages/98765/Guide");
    });

    it("streams a download into the target", async () => {
        const chunks: Buffer[] = [];

        await client.download(`${client.baseUrl}/file`, new Writable({
            write(chunk, _, done) {
                chunks.push(chunk);
                done();
            }
        }), "file.txt");

        expect(Buffer.concat(chunks).toString()).toBe("file content");
        expect(requests[requests.length - 1].authorization).toContain("Basic ");
    });

    it("fails a download that the server refuses", async () => {
        const target = new Writable({write: (_, __, done) => done()});

        await expect(client.download(`${client.baseUrl}/missing`, target, "x.txt")).rejects.toBeDefined();
    });
});
