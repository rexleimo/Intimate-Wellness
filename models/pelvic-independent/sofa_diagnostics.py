"""Read-only process/scene diagnostics for native allocation failures on Windows."""
import ctypes
from ctypes import wintypes


class ProcessMemory(ctypes.Structure):
    _fields_ = [('cb', wintypes.DWORD), ('PageFaultCount', wintypes.DWORD)] + [
        (name, ctypes.c_size_t) for name in ['PeakWorkingSetSize', 'WorkingSetSize',
        'QuotaPeakPagedPoolUsage', 'QuotaPagedPoolUsage', 'QuotaPeakNonPagedPoolUsage',
        'QuotaNonPagedPoolUsage', 'PagefileUsage', 'PeakPagefileUsage', 'PrivateUsage']]


class SystemMemory(ctypes.Structure):
    _fields_ = [('dwLength', wintypes.DWORD), ('dwMemoryLoad', wintypes.DWORD)] + [
        (name, ctypes.c_ulonglong) for name in ['ullTotalPhys', 'ullAvailPhys',
        'ullTotalPageFile', 'ullAvailPageFile', 'ullTotalVirtual', 'ullAvailVirtual', 'ullAvailExtendedVirtual']]


def process_resources():
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    psapi = ctypes.WinDLL('psapi', use_last_error=True)
    kernel.GetCurrentProcess.restype = wintypes.HANDLE
    psapi.GetProcessMemoryInfo.argtypes = [wintypes.HANDLE, ctypes.POINTER(ProcessMemory), wintypes.DWORD]
    kernel.GlobalMemoryStatusEx.argtypes = [ctypes.POINTER(SystemMemory)]
    process, system = ProcessMemory(), SystemMemory()
    process.cb, system.dwLength = ctypes.sizeof(process), ctypes.sizeof(system)
    if not psapi.GetProcessMemoryInfo(kernel.GetCurrentProcess(), ctypes.byref(process), process.cb):
        raise ctypes.WinError(ctypes.get_last_error())
    if not kernel.GlobalMemoryStatusEx(ctypes.byref(system)):
        raise ctypes.WinError(ctypes.get_last_error())
    return {'privateBytes': process.PrivateUsage, 'residentBytes': process.WorkingSetSize,
            'peakResidentBytes': process.PeakWorkingSetSize, 'availablePhysicalBytes': system.ullAvailPhys,
            'availableCommitBytes': system.ullAvailPageFile, 'commitLimitBytes': system.ullTotalPageFile}


def scene_counts(root):
    pending, seen, objects, mechanics = [root], set(), 0, 0
    while pending:
        node = pending.pop()
        path = node.getPathName()
        if path in seen:
            continue
        seen.add(path)
        pending.extend(node.children)
        objects += len(node.objects)
        mechanics += sum(obj.getClassName() == 'MechanicalObject' for obj in node.objects)
    return {'nodes': len(seen), 'objects': objects, 'mechanicalObjects': mechanics}
