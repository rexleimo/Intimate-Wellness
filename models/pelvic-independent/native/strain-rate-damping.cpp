// Experimental objective viscosity. Geometry is lagged within each implicit
// velocity solve; both force and native damping matrix use the same tensor.
#include <sofa/core/ObjectFactory.h>
#include <sofa/core/MechanicalParams.h>
#include <sofa/core/behavior/ForceField.h>
#include <sofa/core/behavior/BaseLocalForceFieldMatrix.h>
#include <sofa/defaulttype/VecTypes.h>
#include <sofa/type/fixed_array.h>
#include <array>
#include <cmath>
#include <stdexcept>

namespace pelvic {
using NativeForce = sofa::core::behavior::ForceField<sofa::defaulttype::Vec3Types>;
using ScalarList = sofa::type::vector<double>;
using Cells = sofa::type::vector<sofa::type::fixed_array<unsigned, 4>>;

class StrainRateDampingForceField final : public NativeForce {
public:
    SOFA_CLASS(StrainRateDampingForceField, NativeForce);
    sofa::core::objectmodel::Data<Cells> cells;
    sofa::core::objectmodel::Data<VecCoord> gradients;
    sofa::core::objectmodel::Data<ScalarList> volumes, shear, lame;
    sofa::core::objectmodel::Data<double> coefficient;

    StrainRateDampingForceField()
        : cells(initData(&cells, "tetrahedra", "Element node indices")),
          gradients(initData(&gradients, "gradients", "Four reference shape gradients per element")),
          volumes(initData(&volumes, "volumes", "Positive reference volumes")),
          shear(initData(&shear, "shear", "Element shear modulus")),
          lame(initData(&lame, "lame", "Element Lame lambda")),
          coefficient(initData(&coefficient, 0.01, "coefficient", "Strain-rate viscosity coefficient in seconds")) {}

    void init() override {
        NativeForce::init();
        const auto count = cells.getValue().size();
        if (!mstate || !count || gradients.getValue().size() != 4 * count ||
            volumes.getValue().size() != count || shear.getValue().size() != count ||
            lame.getValue().size() != count || !std::isfinite(coefficient.getValue()) || coefficient.getValue() < 0)
            throw std::invalid_argument("Invalid strain-rate viscosity inputs");
        for (size_t t = 0; t < count; ++t) {
            if (!(volumes.getValue()[t] > 0) || !(shear.getValue()[t] > 0) || !(lame.getValue()[t] >= 0) ||
                !std::isfinite(volumes.getValue()[t]) || !std::isfinite(shear.getValue()[t]) || !std::isfinite(lame.getValue()[t]))
                throw std::invalid_argument("Invalid viscosity reference volume or modulus");
            for (const auto node : cells.getValue()[t])
                if (node >= mstate->getSize()) throw std::invalid_argument("Viscosity node out of bounds");
            for (unsigned a = 0; a < 4; ++a)
                for (unsigned i = 0; i < 3; ++i)
                    if (!std::isfinite(gradients.getValue()[4 * t + a][i]))
                        throw std::invalid_argument("Nonfinite viscosity gradient");
        }
        update(mstate->read(sofa::core::vec_id::read_access::position)->getValue());
    }

    void addForce(const sofa::core::MechanicalParams*, DataVecDeriv& force,
                  const DataVecCoord& positions, const DataVecDeriv& velocity) override {
        update(positions.getValue());
        apply(force, velocity.getValue(), 1.0);
    }

    void addDForce(const sofa::core::MechanicalParams* params, DataVecDeriv& force,
                   const DataVecDeriv& direction) override {
        apply(force, direction.getValue(), params->bFactor());
    }

    void buildDampingMatrix(sofa::core::behavior::DampingMatrix* matrix) override {
        auto derivative = matrix->getForceDerivativeIn(mstate).withRespectToVelocityIn(mstate);
        eachEntry([&](unsigned row, unsigned column, double value) { derivative(row, column) += -value; });
    }

    void addBToMatrix(sofa::linearalgebra::BaseMatrix* matrix, SReal factor, unsigned& offset) override {
        eachEntry([&](unsigned row, unsigned column, double value) { matrix->add(offset + row, offset + column, -factor * value); });
    }

    // Picard linearization: position dependence is held at the step's state.
    void buildStiffnessMatrix(sofa::core::behavior::StiffnessMatrix*) override {}
    void addKToMatrix(const sofa::core::MechanicalParams*, const sofa::core::behavior::MultiMatrixAccessor*) override {}
    SReal getPotentialEnergy(const sofa::core::MechanicalParams*, const DataVecCoord&) const override { return 0; }

private:
    std::vector<std::array<double, 144>> matrices;

    void update(const VecCoord& positions) {
        matrices.resize(cells.getValue().size());
        for (size_t t = 0; t < matrices.size(); ++t) {
            double deformation[3][3]{};
            const auto& element = cells.getValue()[t];
            for (unsigned a = 0; a < 4; ++a)
                for (unsigned i = 0; i < 3; ++i)
                    for (unsigned j = 0; j < 3; ++j)
                        deformation[i][j] += positions[element[a]][i] * gradients.getValue()[4 * t + a][j];
            double b[9][12]{}, trace[12]{};
            for (unsigned a = 0; a < 4; ++a)
                for (unsigned axis = 0; axis < 3; ++axis) {
                    const auto& gradient = gradients.getValue()[4 * t + a];
                    const auto column = 3 * a + axis;
                    for (unsigned i = 0; i < 3; ++i)
                        for (unsigned j = 0; j < 3; ++j)
                            b[3 * i + j][column] = .5 * (deformation[axis][i] * gradient[j] + deformation[axis][j] * gradient[i]);
                    trace[column] = b[0][column] + b[4][column] + b[8][column];
                }
            for (size_t i = 0; i < 12; ++i)
                for (size_t j = 0; j < 12; ++j) {
                    double product = 0;
                    for (size_t k = 0; k < 9; ++k) product += b[k][i] * b[k][j];
                    matrices[t][12 * i + j] = coefficient.getValue() * volumes.getValue()[t] *
                        (2 * shear.getValue()[t] * product + lame.getValue()[t] * trace[i] * trace[j]);
                }
        }
    }

    void apply(DataVecDeriv& output, const VecDeriv& velocity, double factor) {
        auto* force = output.beginEdit();
        force->resize(velocity.size());
        eachEntry([&](unsigned row, unsigned column, double value) {
            (*force)[row / 3][row % 3] -= factor * value * velocity[column / 3][column % 3];
        });
        output.endEdit();
    }

    template<class Function> void eachEntry(Function function) const {
        for (size_t t = 0; t < matrices.size(); ++t) {
            const auto& element = cells.getValue()[t];
            for (size_t i = 0; i < 12; ++i)
                for (size_t j = 0; j < 12; ++j)
                    function(3 * element[i / 3] + i % 3, 3 * element[j / 3] + j % 3, matrices[t][12 * i + j]);
        }
    }
};
}

extern "C" {
__declspec(dllexport) void initExternalModule() {}
__declspec(dllexport) const char* getModuleName() { return "PelvicViscosity"; }
__declspec(dllexport) const char* getModuleVersion() { return "0.1.0-experimental"; }
__declspec(dllexport) const char* getModuleLicense() { return "Unspecified"; }
__declspec(dllexport) const char* getModuleDescription() { return "Independent pelvic strain-rate viscosity candidate"; }
__declspec(dllexport) void registerObjects(sofa::core::ObjectFactory* factory) {
    factory->registerObjects(sofa::core::ObjectRegistrationData("Objective strain-rate dissipation with native velocity matrix")
                             .add<pelvic::StrainRateDampingForceField>());
}
}
