package in.codefarm.ai.documents;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.BDDMockito.given;
import static org.mockito.BDDMockito.willAnswer;
import static org.mockito.BDDMockito.willThrow;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.documents.repository.PassageQuery;
import in.codefarm.ai.jobs.service.JobWorker;
import in.codefarm.ai.llm.EmbeddingGateway;
import in.codefarm.ai.support.Browser;
import in.codefarm.ai.support.FakeEmbeddings;
import in.codefarm.ai.support.InMemoryStorage;
import in.codefarm.ai.support.Pdfs;
import in.codefarm.ai.support.PostgresTest;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.assertj.MockMvcTester;

@PostgresTest
class DocumentsTest {

    private static final String KAFKA = """
            # Kafka

            ## Static membership
            Set `group.instance.id` and a member keeps its partitions after a restart.

            ## Rebalancing
            The coordinator hands out the partitions again when a member joins or leaves.
            """;

    @Autowired MockMvcTester mvc;
    @Autowired JdbcClient jdbc;
    @Autowired JobWorker jobs;
    @Autowired InMemoryStorage storage;
    @Autowired PassageQuery passages;
    @MockitoBean EmbeddingGateway embeddings;

    private Browser browser;

    @BeforeEach
    void setUp() {
        jdbc.sql("DELETE FROM jobs").update();
        storage.down = false;
        browser = Browser.signedIn(mvc);
        given(embeddings.model()).willReturn("fake");
        ollamaIsUp();
    }

    private void ollamaIsUp() {
        willAnswer(call -> FakeEmbeddings.of(call.<List<String>>getArgument(0))).given(embeddings).embedPassages(any());
        willAnswer(call -> FakeEmbeddings.of(call.<String>getArgument(0))).given(embeddings).embedQuestion(any());
    }

    private void ollamaIsDown() {
        var down = new ApiException(ErrorCode.MODEL_UNAVAILABLE, "Start Ollama, then retry.");
        willThrow(down).given(embeddings).embedPassages(any());
        willThrow(down).given(embeddings).embedQuestion(any());
    }

    private Browser.Reply upload(String name, byte[] content) {
        return browser.upload("/documents", name, content);
    }

    private String upload(String name, String text) {
        return upload(name, text.getBytes(StandardCharsets.UTF_8)).expect(201, "Document").at("$.id");
    }

    private void runJobs() {
        while (jobs.runNext()) {}
    }

    private Browser.Reply document(String id) {
        return browser.get("/documents/" + id).expect(200, "Document");
    }

    private Browser.Reply search(String query) {
        return browser.get("/documents/search?q=" + query).expect(200, "DocumentSearchResult");
    }

    private long count(String table) {
        return jdbc.sql("SELECT count(*) FROM " + table + " WHERE user_id = :id")
                .param("id", userId()).query(Long.class).single();
    }

    private UUID userId() {
        return UUID.fromString(browser.get("/auth/me").at("$.id"));
    }

    @Test
    void aFileIsProcessed_andFound() {
        Browser.Reply sent = upload("kafka.md", KAFKA.getBytes(StandardCharsets.UTF_8)).expect(201, "Document");
        assertThat(sent.<String>at("$.status")).isEqualTo("processing");
        assertThat(sent.<String>at("$.stage")).isEqualTo("queued");
        assertThat(sent.<String>at("$.scope")).isEqualTo("library");
        runJobs();
        Browser.Reply ready = document(sent.at("$.id"));
        assertThat(ready.<String>at("$.status")).isEqualTo("ready");
        assertThat(ready.<Integer>at("$.chunkCount")).isEqualTo(1);
        assertThat(ready.<Object>at("$.progress")).isNull();

        Browser.Reply found = search("How do I set group.instance.id?");
        assertThat(found.<String>at("$.items[0].fileName")).isEqualTo("kafka.md");
        assertThat(found.<String>at("$.items[0].heading")).as("shared by its sections").isEqualTo("Kafka");
        assertThat(found.<Integer>at("$.items[0].wordRank")).isEqualTo(1);
        assertThat(found.<Boolean>at("$.byMeaning")).isTrue();
    }

    @Test
    void thePageOfAPdfIsKept() {
        String id = upload("book.pdf", Pdfs.withPages("Zebras live here. " + "Stripes are black. ".repeat(4), "x")).expect(201, "Document").at("$.id");
        runJobs();
        assertThat(document(id).<Integer>at("$.pageCount")).isEqualTo(2);
        assertThat(search("zebras").<Integer>at("$.items[0].page")).isEqualTo(1);
    }

    @Test
    void meaningAndWordsAreCombined() {
        upload("meaning.txt", "My car needs a new tyre");
        upload("words.txt", "Error ERR-4711 appears in the log");
        upload("both.txt", "The automobile shows ERR-4711");
        runJobs();
        assertThat(search("automobile").<List<String>>at("$.items[?(@.fileName=='meaning.txt')].wordRank")).containsExactly((String) null);
        assertThat(search("automobile").<List<String>>at("$.items[0,1].fileName")).containsExactlyInAnyOrder("both.txt", "meaning.txt");
        assertThat(search("ERR-4711 automobile").<String>at("$.items[0].fileName")).isEqualTo("both.txt");
        Browser.Reply meaningOnly = search("automobile");
        assertThat(meaningOnly.<List<Object>>at("$.items[?(@.fileName=='meaning.txt')].similarity")).singleElement()
                .satisfies(s -> assertThat(((Number) s).doubleValue()).isBetween(0.0, 1.0));
        assertThat(search("?? the '|&!").<List<Object>>at("$.items[*].wordRank")).as("no words to look for").containsOnlyNulls();
        ollamaIsDown();
        assertThat(search("ERR-4711").<List<Object>>at("$.items[*].similarity")).as("found by words only").isNotEmpty().containsOnlyNulls();
    }

    @Test
    void aRareWordCountsMoreThanCommonOnes() {
        for (int i = 0; i < 8; i++) {
            upload("common" + i + ".txt", "The chat app shows a chat and another chat in the app " + i);
        }
        upload("rare.txt", "Connections are closed by Netty");
        runJobs();
        assertThat(search("Why does the chat app use Netty?").<List<String>>at("$.items[?(@.wordRank==1)].fileName")).containsExactly("rare.txt");
    }

    @Test
    void withoutOllamaASearchStillFindsWords_andAFileCanBeRetried() {
        upload("kafka.md", KAFKA);
        runJobs();
        ollamaIsDown();
        Browser.Reply found = search("coordinator");
        assertThat(found.<Boolean>at("$.byMeaning")).isFalse();
        assertThat(found.<List<?>>at("$.items")).hasSize(1);

        String id = upload("other.md", "Text about the coordinator");
        runJobs();
        Browser.Reply failed = document(id);
        assertThat(failed.<String>at("$.status")).isEqualTo("failed");
        assertThat(failed.<String>at("$.errorCode")).isEqualTo("EMBEDDING_UNAVAILABLE");
        assertThat(search("coordinator").<List<?>>at("$.items")).as("only files that are ready").hasSize(1);

        ollamaIsUp();
        Browser.Reply retried = browser.post("/documents/" + id + "/reprocess", null).expect(202, "Document");
        assertThat(retried.<String>at("$.status")).isEqualTo("processing");
        browser.post("/documents/" + id + "/reprocess", null).expectProblem(409, "CONFLICT");
        runJobs();
        assertThat(document(id).<String>at("$.status")).isEqualTo("ready");
        assertThat(search("coordinator").<List<?>>at("$.items")).hasSize(2);
    }

    @Test
    void aReadyFileCanBeProcessedAgain_withoutDoubleChunks() {
        String id = upload("kafka.md", KAFKA);
        runJobs();
        browser.post("/documents/" + id + "/reprocess", null).expect(202, "Document");
        runJobs();
        assertThat(document(id).<Integer>at("$.chunkCount")).isEqualTo(1);
        assertThat(count("document_chunks")).isEqualTo(1);
    }

    @Test
    void filesThatCannotBeReadSayWhy() {
        String empty = upload("scan.pdf", Pdfs.withPages("", "")).expect(201, "Document").at("$.id");
        String broken = upload("broken.pdf", "%PDF-nothing".getBytes(StandardCharsets.UTF_8)).expect(201, "Document").at("$.id");
        runJobs();
        assertThat(document(empty).<String>at("$.errorCode")).isEqualTo("NO_TEXT_FOUND");
        assertThat(document(broken).<String>at("$.errorCode")).isEqualTo("EXTRACTION_FAILED");
    }

    @Test
    void deletingRemovesEverything_evenIfTheStorageIsDownForAWhile() {
        String id = upload("kafka.md", KAFKA);
        runJobs();
        String key = userId() + "/" + id;
        assertThat(storage.files).containsKey(key);
        storage.down = true;
        assertThat(browser.delete("/documents/" + id).status()).isEqualTo(204);
        browser.get("/documents/" + id).expectProblem(404, "NOT_FOUND");
        assertThat(count("document_chunks")).isZero();
        assertThat(jdbc.sql("SELECT count(*) FROM chunk_embeddings_768 e WHERE NOT EXISTS (SELECT FROM document_chunks c WHERE c.id = e.chunk_id)")
                .query(Long.class).single()).isZero();
        runJobs();
        assertThat(storage.files).containsKey(key);
        storage.down = false;
        jdbc.sql("UPDATE jobs SET run_after = now()").update();
        runJobs();
        assertThat(storage.files).doesNotContainKey(key);
    }

    @Test
    void deletingWhileItIsProcessedLeavesNothing() {
        String id = upload("kafka.md", KAFKA);
        willAnswer(call -> {
            assertThat(browser.delete("/documents/" + id).status()).isEqualTo(204);
            return FakeEmbeddings.of(call.<List<String>>getArgument(0));
        }).given(embeddings).embedPassages(any());
        runJobs();
        assertThat(count("document_chunks")).isZero();
        assertThat(browser.get("/documents").<List<?>>at("$")).isEmpty();
        assertThat(storage.files).doesNotContainKey(userId() + "/" + id);
    }

    @Test
    void progressIsVisible_andALongFileGoesOnAfterACrash() {
        String id = upload("long.txt", ("A sentence about something else. ".repeat(60) + "\n\n").repeat(20));
        int[] calls = {0};
        willAnswer(call -> {
            if (calls[0]++ == 1) {
                Browser.Reply now = document(id);
                assertThat(now.<String>at("$.stage")).isEqualTo("embedding");
                assertThat(now.<Integer>at("$.progress.chunksDone")).isEqualTo(16);
                throw new IllegalStateException("Something unexpected");
            }
            return FakeEmbeddings.of(call.<List<String>>getArgument(0));
        }).given(embeddings).embedPassages(any());
        runJobs();
        int total = document(id).at("$.progress.chunksTotal");
        assertThat(total).isGreaterThan(16);
        jdbc.sql("UPDATE jobs SET run_after = now()").update();
        runJobs();
        assertThat(document(id).<Integer>at("$.chunkCount")).isEqualTo(total);
        assertThat(calls[0]).as("the first batch isn't embedded twice").isEqualTo(2 + Math.ceilDiv(total - 16, 16));
    }

    @Test
    void nobodyWaitsForeverForAFileThatKeepsFailing() {
        String id = upload("kafka.md", KAFKA);
        willThrow(new IllegalStateException("Again")).given(embeddings).embedPassages(any());
        for (int i = 0; i < 10; i++) {
            jdbc.sql("UPDATE jobs SET run_after = now() WHERE status = 'QUEUED'").update();
            runJobs();
        }
        assertThat(document(id).<String>at("$.status")).isEqualTo("failed");
    }

    @Test
    void refusedUploadsStoreNothing() {
        int before = storage.files.size();
        upload("a.md", new byte[0]).expectProblem(400, "VALIDATION_FAILED");
        upload("a.png", new byte[] {1}).expectProblem(415, "UNSUPPORTED_FILE_TYPE");
        upload("a.pdf", new byte[] {1}).expectProblem(415, "UNSUPPORTED_FILE_TYPE");
        browser.upload("/documents?projectId=" + UUID.randomUUID(), "a.md", new byte[] {'a'}).expectProblem(400, "VALIDATION_FAILED");
        String project = browser.post("/projects", "{\"name\":\"P\"}").expect(201, "Project").at("$.id");
        browser.upload("/documents?forChat=true&projectId=" + project, "a.md", new byte[] {'a'}).expectProblem(400, "VALIDATION_FAILED");
        browser.upload("/documents?path=../a.md", "a.md", new byte[] {'a'}).expectProblem(400, "VALIDATION_FAILED");
        browser.post("/documents", null).expect(400, "ProblemDetails");
        storage.down = true;
        upload("a.md", new byte[] {'a'}).expectProblem(503, "STORAGE_UNAVAILABLE");
        storage.down = false;
        assertThat(storage.files).hasSize(before);

        assertThat(upload("C:\\files\\a.md", new byte[] {'a'}).expect(201, "Document").<String>at("$.fileName")).isEqualTo("a.md");
        upload("a.md", new byte[] {'b'}).expectProblem(409, "CONFLICT");
        assertThat(storage.files).hasSize(before + 1);
        assertThat(browser.get("/documents").<List<?>>at("$")).hasSize(1);
    }

    @Test
    void simultaneousUploadsOfOneNameKeepOneFile() throws Exception {
        int before = storage.files.size();
        userId();
        try (var threads = Executors.newFixedThreadPool(6)) {
            var replies = threads.invokeAll(Collections.<Callable<Integer>>nCopies(6, () -> upload("same.md", new byte[] {'a'}).status()));
            List<Integer> statuses = new ArrayList<>();
            for (var reply : replies) {
                statuses.add(reply.get());
            }
            assertThat(statuses).containsOnlyOnce(201).containsOnly(201, 409);
        }
        assertThat(storage.files).hasSize(before + 1);
    }

    @Test
    void searchesAreChecked() {
        browser.get("/documents/search?q= a ").expectProblem(400, "VALIDATION_FAILED");
        browser.get("/documents/search").expectProblem(400, "VALIDATION_FAILED");
        browser.get("/documents/search?q=kafka&limit=0").expectProblem(400, "VALIDATION_FAILED");
        assertThat(search("kafka").<List<?>>at("$.items")).isEmpty();
    }

    @Test
    void anotherUserFindsNothing_evenWithManyCloserPassages() {
        String id = upload("secret.txt", "The zebra password is stripes");
        for (int i = 0; i < 60; i++) {
            upload("zebra" + i + ".txt", "zebra zebra zebra " + i);
        }
        runJobs();
        Browser owner = browser;
        browser = Browser.signedIn(mvc);
        assertThat(search("zebra password").<List<?>>at("$.items")).isEmpty();
        browser.get("/documents/" + id).expectProblem(404, "NOT_FOUND");
        browser.delete("/documents/" + id).expectProblem(404, "NOT_FOUND");
        browser.post("/documents/" + id + "/reprocess", null).expectProblem(404, "NOT_FOUND");

        // The own passage is far away from the question, and those of the other user are close to it.
        upload("mine.txt", "Something completely different");
        runJobs();
        assertThat(search("zebra").<List<String>>at("$.items[*].fileName")).containsExactly("mine.txt");
        assertThat(passages.search(userId(), "zebra", FakeEmbeddings.of("zebra"), "fake", Scope.everythingButChats(), null, 30)).hasSize(1);
        browser = owner;
        assertThat(search("password stripes").<String>at("$.items[0].fileName")).isEqualTo("secret.txt");
    }
}
