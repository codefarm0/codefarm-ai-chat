package in.codefarm.ai;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;

import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;
import org.junit.jupiter.api.Test;
import org.springframework.modulith.core.ApplicationModules;

class ArchitectureTest {

    private static final JavaClasses CLASSES = new ClassFileImporter()
            .withImportOption(new ImportOption.DoNotIncludeTests())
            .importPackages("in.codefarm.ai");

    /** No cycles, and a module may use only the types in another module's top package. */
    @Test
    void modulesKeepTheirBoundaries() {
        ApplicationModules.of(CodefarmAiApplication.class).verify();
    }

    @Test
    void controllersGoThroughServices() {
        noClasses().that().resideInAPackage("..controller..")
                .should().dependOnClassesThat().resideInAnyPackage("..repository..", "..entity..")
                .check(CLASSES);
    }

    @Test
    void lowerLayersDoNotKnowTheWeb() {
        noClasses().that().resideInAnyPackage("..service..", "..repository..")
                .should().dependOnClassesThat().resideInAnyPackage("..controller..", "jakarta.servlet..", "org.springframework.web..")
                .check(CLASSES);
    }

    @Test
    void repositoriesDoNotCallServices() {
        noClasses().that().resideInAPackage("..repository..")
                .should().dependOnClassesThat().resideInAPackage("..service..")
                .check(CLASSES);
    }
}
