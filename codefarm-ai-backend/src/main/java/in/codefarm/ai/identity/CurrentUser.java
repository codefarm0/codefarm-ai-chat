package in.codefarm.ai.identity;

import java.util.UUID;

/** The signed-in user of this request. Controllers pass the id on, and every query filters by it. */
public interface CurrentUser {

    UUID id();
}
