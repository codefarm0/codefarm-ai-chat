package in.codefarm.ai.llm;

public record LLMMessage(Role role, String text) {

    public enum Role {
        SYSTEM,
        USER,
        ASSISTANT
    }
}
