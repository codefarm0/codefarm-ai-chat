plugins {
    java
    id("org.springframework.boot") version "4.1.3"
    id("io.spring.dependency-management") version "1.1.7"
}

group = "in.codefarm"
version = "0.0.1-SNAPSHOT"

java {
    toolchain {
        languageVersion = JavaLanguageVersion.of(25)
    }
}

repositories {
    mavenCentral()
}

dependencyManagement {
    imports {
        mavenBom("org.springframework.modulith:spring-modulith-bom:2.1.3")
        mavenBom("org.springframework.ai:spring-ai-bom:2.0.3")
        mavenBom("software.amazon.awssdk:bom:2.61.1")
    }
}

dependencies {
    implementation("org.springframework.boot:spring-boot-starter-webmvc")
    implementation("org.springframework.boot:spring-boot-starter-validation")
    implementation("org.springframework.boot:spring-boot-starter-restclient")
    implementation("org.springframework.boot:spring-boot-starter-data-jdbc")
    implementation("org.springframework.boot:spring-boot-starter-flyway")
    implementation("org.springframework.boot:spring-boot-starter-actuator")
    implementation("org.springframework.boot:spring-boot-starter-security")
    implementation("org.springframework.boot:spring-boot-starter-session-jdbc")
    // Argon2, which Spring Security needs a library for.
    implementation("org.bouncycastle:bcprov-jdk18on:1.87")
    // Only the client, without Spring AI's auto-configuration: llm.ollama builds it from the model catalog.
    implementation("org.springframework.ai:spring-ai-ollama")
    implementation("io.projectreactor.netty:reactor-netty-http")
    implementation("org.apache.pdfbox:pdfbox:3.0.8")
    // One small synchronous HTTP client is enough for a storage on this machine.
    implementation("software.amazon.awssdk:s3") {
        exclude(group = "software.amazon.awssdk", module = "netty-nio-client")
        exclude(group = "software.amazon.awssdk", module = "apache-client")
        exclude(group = "software.amazon.awssdk", module = "apache5-client")
    }
    implementation("software.amazon.awssdk:url-connection-client")
    runtimeOnly("org.flywaydb:flyway-database-postgresql")
    runtimeOnly("org.postgresql:postgresql")

    testImplementation("org.springframework.boot:spring-boot-starter-webmvc-test")
    testImplementation("org.springframework.boot:spring-boot-starter-security-test")
    testImplementation("org.springframework.boot:spring-boot-testcontainers")
    testImplementation("org.springframework.modulith:spring-modulith-starter-test")
    testImplementation("org.testcontainers:testcontainers-postgresql")
    testImplementation("org.testcontainers:testcontainers-junit-jupiter")
    // Tool arguments are checked against each tool's schema, and tests check responses against the contract.
    implementation("com.networknt:json-schema-validator:3.0.9")
    // Web pages to text, for the page reader.
    implementation("org.jsoup:jsoup:1.22.1")
    // MCP client: the protocol SDK, versioned by Spring AI's BOM. The tool loop stays ours (ADR 007).
    implementation("org.springframework.ai:spring-ai-mcp")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

val contract = file("../docs/api/openapi.yaml")

tasks.test {
    useJUnitPlatform()
    // A change to the contract must rerun the contract tests.
    inputs.file(contract)
    systemProperty("contract.path", contract.absolutePath)
    // Mockito's agent, loaded up front because JDK 25 warns when it attaches itself.
    val mockito = configurations.testRuntimeClasspath.get().files.first { it.name.startsWith("mockito-core") }
    jvmArgs("-javaagent:$mockito", "-Xshare:off")
}

tasks.withType<JavaExec> {
    // Netty loads a native library, and JDK 25 warns about it otherwise.
    jvmArgs("--enable-native-access=ALL-UNNAMED")
}

// The test sources have a second main class, the MCP server for tests.
tasks.named<org.springframework.boot.gradle.tasks.run.BootRun>("bootTestRun") {
    mainClass = "in.codefarm.ai.TestCodefarmAiApplication"
}
