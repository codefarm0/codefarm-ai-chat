package in.codefarm.ai.llm;

import java.util.Optional;
import java.util.Set;

/** The process that runs the models. */
public interface ModelRuntime {

    /** Asks the runtime whether it is there. Never throws, and answers within a few seconds. */
    RuntimeStatus status();

    /** The {@code runtimeModel} names it can run now. Empty if it doesn't answer. */
    Optional<Set<String>> installedModels();
}
