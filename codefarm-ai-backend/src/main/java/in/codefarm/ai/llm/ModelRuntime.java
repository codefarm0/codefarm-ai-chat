package in.codefarm.ai.llm;

/** The process that runs the models. */
public interface ModelRuntime {

    /** Asks the runtime whether it is there. Never throws, and answers within a few seconds. */
    RuntimeStatus status();
}
