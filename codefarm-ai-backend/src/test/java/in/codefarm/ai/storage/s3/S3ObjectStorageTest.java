package in.codefarm.ai.storage.s3;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import java.net.URI;
import java.util.Random;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/** Against the storage that Compose starts, with the same command. */
@Testcontainers
class S3ObjectStorageTest {

    @Container
    static final GenericContainer<?> SEAWEED = new GenericContainer<>("chrislusf/seaweedfs:4.58")
            .withCommand("mini", "-dir=/data")
            .withEnv("AWS_ACCESS_KEY_ID", "key")
            .withEnv("AWS_SECRET_ACCESS_KEY", "secret")
            .withEnv("S3_BUCKET", "documents")
            .withExposedPorts(8333)
            .waitingFor(Wait.forHttp("/healthz").forPort(8333));

    private static S3ObjectStorage storage(String secret) {
        return new S3ObjectStorage(new StorageProperties(
                URI.create("http://localhost:" + SEAWEED.getMappedPort(8333)), "key", secret, "documents"));
    }

    private static void assertUnavailable(Runnable call) {
        assertThatThrownBy(call::run).isInstanceOfSatisfying(ApiException.class,
                e -> assertThat(e.code()).isEqualTo(ErrorCode.STORAGE_UNAVAILABLE));
    }

    @Test
    void aFileIsStoredReadAndDeleted() {
        S3ObjectStorage storage = storage("secret");
        byte[] content = new byte[6_000_000];
        new Random(1).nextBytes(content);
        storage.put("user/file", content, "application/pdf");
        assertThat(storage.get("user/file")).isEqualTo(content);
        storage.delete("user/file");
        assertUnavailable(() -> storage.get("user/file"));
        storage.delete("user/file");
    }

    @Test
    void aWrongKeyIsRefused() {
        assertUnavailable(() -> storage("wrong").put("user/file", new byte[] {1}, "text/plain"));
    }

    @Test
    void aStorageThatIsDownIsReported() {
        var storage = new S3ObjectStorage(new StorageProperties(URI.create("http://localhost:1"), "key", "secret", "documents"));
        assertUnavailable(() -> storage.put("user/file", new byte[] {1}, "text/plain"));
    }
}
