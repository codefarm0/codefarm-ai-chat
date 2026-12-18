package in.codefarm.ai.storage.s3;

import java.net.URI;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("codefarm.storage")
record StorageProperties(URI endpoint, String accessKey, String secretKey, String bucket) {}
