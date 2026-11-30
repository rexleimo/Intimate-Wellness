// Add native matrix assembly to SOFA's existing rigid joint spring law.
// Entries are obtained from its own addSpringDForce, not a second force law.
#include <sofa/component/solidmechanics/spring/JointSpringForceField.h>
#include <sofa/component/solidmechanics/spring/JointSpring.h>
#include <sofa/core/ObjectFactory.h>
#include <sofa/core/MechanicalParams.h>
#include <sofa/core/behavior/BaseLocalForceFieldMatrix.h>
#include <sofa/core/behavior/MultiMatrixAccessor.h>
#include <stdexcept>

namespace pelvic {
using NativeJoint = sofa::component::solidmechanics::spring::JointSpringForceField<sofa::defaulttype::Rigid3Types>;
class AssembledJointSpringForceField final : public NativeJoint {
public:
    SOFA_CLASS(AssembledJointSpringForceField, NativeJoint);
    void init() override {
        NativeJoint::init();
        if (!this->mstate1 || this->mstate1 != this->mstate2)
            throw std::invalid_argument("Assembled joints require one shared rigid mechanical state");
        for (const auto& spring : d_springs.getValue())
            if (spring.kd != 0)
                throw std::invalid_argument("Assembled joint candidate requires zero joint damping");
    }
    void addKToMatrix(const sofa::core::MechanicalParams* params,
                      const sofa::core::behavior::MultiMatrixAccessor* accessor) override {
        const auto ref = accessor->getMatrix(this->mstate1);
        const auto factor = params->kFactorIncludingRayleighDamping(this->rayleighStiffness.getValue());
        eachEntry([&](unsigned row, unsigned column, double value) {
            ref.matrix->add(ref.offset + row, ref.offset + column, factor * value);
        });
    }
    void buildStiffnessMatrix(sofa::core::behavior::StiffnessMatrix* matrix) override {
        auto derivative = matrix->getForceDerivativeIn(this->mstate1).withRespectToPositionsIn(this->mstate1);
        eachEntry([&](unsigned row, unsigned column, double value) { derivative(row, column) += value; });
    }
private:
    template<class Function> void eachEntry(Function function) {
        auto* springs = d_springs.beginEdit();
        const auto count = this->mstate1->getSize();
        for (unsigned index = 0; index < springs->size(); ++index) {
            auto& spring = (*springs)[index];
            for (const unsigned node : {spring.m1, spring.m2})
                for (unsigned axis = 0; axis < 6; ++axis) {
                    VecDeriv dx(count), df(count);
                    dx[node][axis] = 1;
                    addSpringDForce(df, dx, df, dx, index, spring, 1.0);
                    for (const unsigned rowNode : {spring.m1, spring.m2})
                        for (unsigned rowAxis = 0; rowAxis < 6; ++rowAxis)
                            function(6 * rowNode + rowAxis, 6 * node + axis, df[rowNode][rowAxis]);
                }
        }
        d_springs.endEdit();
    }
};
}
extern "C" {
__declspec(dllexport) void initExternalModule() {}
__declspec(dllexport) const char* getModuleName() { return "PelvicRod"; }
__declspec(dllexport) const char* getModuleVersion() { return "0.1.0-experimental"; }
__declspec(dllexport) const char* getModuleLicense() { return "Unspecified"; }
__declspec(dllexport) const char* getModuleDescription() { return "Native rigid joint matrix adapter"; }
__declspec(dllexport) void registerObjects(sofa::core::ObjectFactory* factory) {
    factory->registerObjects(sofa::core::ObjectRegistrationData("Existing SOFA rigid joint derivatives assembled for direct solvers")
                             .add<pelvic::AssembledJointSpringForceField>());
}
}
