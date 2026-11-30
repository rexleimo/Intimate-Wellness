// SPDX-License-Identifier: LGPL-2.1-or-later
// Extend SOFA's native response: preserve distinct detected contact features.
// Its fixed spatial deduplication threshold merges different mesh edges at SI
// millimetre scales. Constraint law, mapping, friction and solver stay native.
#include <sofa/component/constraint/lagrangian/model/BaseContactLagrangianConstraint.inl>
#include <sofa/component/constraint/lagrangian/model/UnilateralLagrangianConstraint.inl>
#include <sofa/component/collision/response/contact/BaseUnilateralContactResponse.inl>
#include <sofa/component/collision/response/contact/FrictionContact.inl>
#include <sofa/component/collision/response/mapper/BarycentricContactMapper.inl>
#include <sofa/core/ObjectFactory.h>

namespace pelvic {
template<class First, class Second>
class FeatureFrictionContact final
    : public sofa::component::collision::response::contact::FrictionContact<First, Second> {
    using Native = sofa::component::collision::response::contact::FrictionContact<First, Second>;
public:
    SOFA_CLASS(SOFA_TEMPLATE2(FeatureFrictionContact, First, Second),
               SOFA_TEMPLATE2(sofa::component::collision::response::contact::FrictionContact, First, Second));
    using Native::Native;
    void setDetectionOutputs(typename Native::OutputVector* output) override {
        this->contacts.clear();
        if (this->model1->getContactStiffness(0) == 0 || this->model2->getContactStiffness(0) == 0) {
            msg_error() << "Disabled contact response: zero contact stiffness";
            return;
        }
        auto& candidates = *static_cast<typename Native::TOutputVector*>(output);
        this->contacts.reserve(candidates.size());
        for (auto& candidate : candidates)
            this->contacts.push_back(&candidate);
    }
};
using namespace sofa::component::collision::geometry;
using Point = PointCollisionModel<sofa::defaulttype::Vec3Types>;
using Line = LineCollisionModel<sofa::defaulttype::Vec3Types>;
using Triangle = TriangleCollisionModel<sofa::defaulttype::Vec3Types>;
template<class First, class Second>
using Register = sofa::helper::Creator<sofa::core::collision::Contact::Factory, FeatureFrictionContact<First, Second>>;
Register<Point, Point> pointPoint("FeatureFrictionContactConstraint", true);
Register<Line, Point> linePoint("FeatureFrictionContactConstraint", true);
Register<Line, Line> lineLine("FeatureFrictionContactConstraint", true);
Register<Triangle, Point> trianglePoint("FeatureFrictionContactConstraint", true);
Register<Triangle, Line> triangleLine("FeatureFrictionContactConstraint", true);
Register<Triangle, Triangle> triangleTriangle("FeatureFrictionContactConstraint", true);
}
extern "C" {
__declspec(dllexport) void initExternalModule() {}
__declspec(dllexport) const char* getModuleName() { return "PelvicContact"; }
__declspec(dllexport) const char* getModuleVersion() { return "0.1.0-experimental"; }
__declspec(dllexport) const char* getModuleLicense() { return "LGPL-2.1-or-later"; }
__declspec(dllexport) const char* getModuleDescription() { return "Native friction retaining detected mesh features"; }
__declspec(dllexport) void registerObjects(sofa::core::ObjectFactory*) {}
}
