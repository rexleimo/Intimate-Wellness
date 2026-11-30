"""Read exported FEBio XML independently and compare every source mesh item."""
import xml.etree.ElementTree as ET
import numpy as np


def audit_import(path, source):
    root = ET.parse(path).getroot()
    expected_points = np.concatenate([np.asarray(body['points']) for body in source['bodies']])*1000
    count = sum(len(body['tetrahedra']) for body in source['bodies'])
    actual_points = np.full_like(expected_points, np.nan)
    actual_cells = np.full((count, 4), -1, dtype=np.int64)
    actual_regions = np.full(count, '', dtype=object)
    domain_material = {item.attrib['name']: item.attrib['mat'] for item in root.find('MeshDomains')}
    point_ids, cell_ids = [], []
    for node_group in root.findall('Mesh/Nodes'):
        for node in node_group:
            node_id = int(node.attrib['id'])-1
            actual_points[node_id] = np.fromstring(node.text, sep=',')
            point_ids.append(node_id)
    for group in root.findall('Mesh/Elements'):
        if group.attrib['type'] != 'tet4':
            raise ValueError('Unexpected element type in tissue import')
        for element in group:
            cell_id = int(element.attrib['id'])-1
            actual_cells[cell_id] = np.fromstring(element.text, sep=',', dtype=int)-1
            actual_regions[cell_id] = domain_material[group.attrib['name']]
            cell_ids.append(cell_id)
    node_sets = {item.attrib['name']: np.fromstring(item.text, sep=',', dtype=int)-1
                 for item in root.findall('Mesh/NodeSet')}
    conditions = {item.attrib['node_set']: item for item in root.findall('Boundary/bc')}
    spring_nodes, spring_coefficients = [], []
    spring_axes_valid = True
    for constraint in root.findall('Constraints/constraint'):
        equations = constraint.findall('linear_constraint')
        nodes = [equation.find('node') for equation in equations]
        spring_axes_valid &= (len(nodes) == 3 and {node.attrib['bc'] for node in nodes} == {'x', 'y', 'z'}
                              and len({node.attrib['id'] for node in nodes}) == 1
                              and all(float(node.text) == 1 for node in nodes)
                              and constraint.findtext('laugon') == '0' and float(constraint.findtext('rhs')) == 0)
        spring_nodes.append(int(nodes[0].attrib['id'])-1)
        spring_coefficients.append(float(constraint.findtext('penalty')))
    expected_cells, expected_regions, expected_springs, expected_coefficients = [], [], [], []
    fixed_valid, offset = True, 0
    for body in source['bodies']:
        points = np.asarray(body['points'])
        cells = np.asarray(body['tetrahedra'])
        expected_cells.append(cells+offset)
        expected_regions.extend(body['regions'])
        fixed = np.asarray(body.get('fixedNodes', []), dtype=int)+offset
        key = body['name']+'_fixed'
        if len(fixed):
            fixed_valid &= np.array_equal(node_sets.get(key), fixed)
            condition = conditions.get(key)
            fixed_valid &= condition is not None and condition.attrib['type'] == 'zero displacement'
            if condition is not None:
                fixed_valid &= all(condition.findtext(axis+'_dof') == '1' for axis in ['x', 'y', 'z'])
        # Independent mass reconstruction, in SI first, then N/mm spring units.
        vertices = points[cells]
        volumes = np.einsum('ij,ij->i', np.cross(vertices[:, 1]-vertices[:, 0], vertices[:, 2]-vertices[:, 0]),
                            vertices[:, 3]-vertices[:, 0])/6
        masses_kg = np.zeros(len(points))
        densities = np.array([source['materials'][region]['density'] for region in body['regions']])
        np.add.at(masses_kg, cells.ravel(), np.repeat(volumes*densities/4, 4))
        if body['name'] == 'reproductive':
            soft = np.flatnonzero((np.abs(points[:, 0]) > .024) & (points[:, 2] > .096))
        elif body['name'] == 'bladder':
            soft = np.flatnonzero(points[:, 1] > .042)
        elif body['name'] == 'rectum':
            soft = np.flatnonzero((points[:, 2] < .014) | (points[:, 2] > .116))
        else:
            raise ValueError('Unexpected body in frozen tissue audit')
        expected_springs.extend(soft+offset)
        expected_coefficients.extend(625*masses_kg[soft]/1000)
        offset += len(points)
    material_valid = True
    for material in root.findall('Material/material'):
        values = source['materials'][material.attrib['name']]
        young, nu = values['young']/1e6, values['poisson']
        material_valid &= (material.attrib['type'] == 'Ogden' and float(material.findtext('m1')) == 6
                           and np.isclose(float(material.findtext('c1')), young/(1+nu), rtol=1e-14, atol=0)
                           and np.isclose(float(material.findtext('k')), young/(3*(1-2*nu)), rtol=1e-14, atol=0)
                           and float(material.findtext('density')) == values['density']*1e-12)
    checks = {'everyNodeExactlyOnce': sorted(point_ids) == list(range(len(expected_points))),
              'everyCellExactlyOnce': sorted(cell_ids) == list(range(count)),
              'coordinatesPreservedMM': bool(np.array_equal(actual_points, expected_points)),
              'topologyPreserved': bool(np.array_equal(actual_cells, np.concatenate(expected_cells))),
              'regionalLabelsPreserved': bool(np.array_equal(actual_regions, expected_regions)),
              'hardBoundarySetsPreserved': bool(fixed_valid),
              'softBoundarySetsPreserved': spring_nodes == expected_springs,
              'finiteSupportEquations': bool(spring_axes_valid),
              'massBasedStiffnessPreserved': bool(np.allclose(spring_coefficients, expected_coefficients, rtol=1e-12, atol=0)),
              'materialUnitsAndInitialModuli': bool(material_valid)}
    return {'passed': all(checks.values()), 'checks': checks, 'nodes': len(expected_points),
            'tetrahedra': count, 'finiteSupportNodes': len(expected_springs)}
